-- Causa da drenagem: retirada pelo provedor de liquidez (evento "remove") × vendas.

alter table pools add column if not exists events_checked_at timestamptz;
alter table pools add column if not exists events_untracked boolean;

alter table pool_metrics add column if not exists first_remove_at timestamptz;
alter table pool_metrics add column if not exists minutes_to_first_remove double precision;
alter table pool_metrics add column if not exists removed_quote double precision;
alter table pool_metrics add column if not exists added_quote double precision;
alter table pool_metrics add column if not exists remove_count int;
alter table pool_metrics add column if not exists drain_cause text;

-- Pools cujos eventos já foram buscados antes desta coluna existir.
update pools p set events_checked_at = e.last_ts
from (select pool_address, max(block_timestamp) as last_ts from liquidity_events group by 1) e
where e.pool_address = p.address and p.events_checked_at is null;

-- Regras (docs/METODOLOGIA.md, seção 5.2):
--   lp_removal   : retiradas somam ≥ 50% do saldo inicial da cotação
--   sell_off     : eventos consultados depois da queda, sem retirada desse tamanho
--   undetermined : DEX sem eventos rastreados pela API, ou eventos ainda não consultados
create or replace function refresh_drain_metrics() returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  update pool_metrics m set
    first_remove_at = e.first_remove,
    minutes_to_first_remove = extract(epoch from (e.first_remove - p.pool_created_at)) / 60,
    removed_quote = e.removed,
    added_quote = e.added,
    remove_count = coalesce(e.n_remove, 0),
    drain_cause = case
      when m.state_now <> 'DRAINED' then null
      when e.removed is not null and p.initial_quote_balance > 0 and e.removed >= 0.5 * p.initial_quote_balance then 'lp_removal'
      when p.events_checked_at is not null and not coalesce(p.events_untracked, false) then 'sell_off'
      else 'undetermined'
    end
  from pools p
  left join lateral (
    select
      min(block_timestamp) filter (where kind = 'remove') as first_remove,
      sum(quote_token_amount) filter (where kind = 'remove') as removed,
      sum(quote_token_amount) filter (where kind = 'add') as added,
      count(*) filter (where kind = 'remove') as n_remove
    from liquidity_events le where le.pool_address = p.address
  ) e on true
  where p.address = m.pool_address;
  get diagnostics n = row_count;
  return n;
end
$$;

revoke execute on function refresh_drain_metrics() from public, anon, authenticated;
