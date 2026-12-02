-- Histórico do desenvolvedor: quem criou o token de cada pool e quantas vezes já retirou liquidez antes.
-- Medido em 02/12/2026: a carteira que retira a liquidez é o developer_address do token
-- (token info da CoinGecko) em 3 de 3 casos testados; 46 carteiras fizeram 56% das retiradas.

alter table tokens add column if not exists developer_address text;
create index if not exists tokens_developer_idx on tokens (developer_address);

alter table pool_metrics add column if not exists developer_address text;
alter table pool_metrics add column if not exists puller_address text;
alter table pool_metrics add column if not exists puller_is_developer boolean;
-- pools do mesmo desenvolvedor já esvaziados pelo provedor ANTES da criação deste pool
alter table pool_metrics add column if not exists dev_prior_pulls int;
-- pools do mesmo desenvolvedor acompanhados antes da criação deste pool
alter table pool_metrics add column if not exists dev_prior_pools int;

create or replace function refresh_developer_metrics() returns int
language plpgsql
set search_path = public
as $$
declare
  n int;
begin
  with dev as (
    select m.pool_address, t.developer_address, p.pool_created_at,
           (select le.from_address from liquidity_events le
             where le.pool_address = m.pool_address and le.kind = 'remove'
             order by le.block_timestamp limit 1) as puller
    from pool_metrics m
    join pools p on p.address = m.pool_address
    left join tokens t on t.address = p.base_token_address
  )
  update pool_metrics m set
    developer_address = d.developer_address,
    puller_address = d.puller,
    puller_is_developer = case when d.puller is null or d.developer_address is null then null
                               else d.puller = d.developer_address end,
    dev_prior_pools = case when d.developer_address is null then null else (
      select count(*) from pools p2 join tokens t2 on t2.address = p2.base_token_address
      where t2.developer_address = d.developer_address and p2.excluded_reason is null
        and p2.universe = 'amm' and p2.pool_created_at < d.pool_created_at) end,
    dev_prior_pulls = case when d.developer_address is null then null else (
      select count(*) from pools p2
      join tokens t2 on t2.address = p2.base_token_address
      join pool_metrics m2 on m2.pool_address = p2.address
      where t2.developer_address = d.developer_address and p2.excluded_reason is null
        and p2.universe = 'amm' and m2.drain_cause = 'lp_removal'
        and m2.first_remove_at < d.pool_created_at) end
  from dev d
  where d.pool_address = m.pool_address;
  get diagnostics n = row_count;
  return n;
end
$$;

revoke execute on function refresh_developer_metrics() from public, anon, authenticated;
