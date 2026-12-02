-- Métricas por pool calculadas dentro do Postgres (sem trafegar snapshots para o app).
-- As regras espelham src/lib/analytics (mesmas fórmulas, tolerâncias e limiares);
-- docs/METODOLOGIA.md é a referência. Atualizada pelo coletor ao fim de cada rodada.

create table if not exists pool_metrics (
  pool_address            text primary key references pools(address) on delete cascade,
  computed_at             timestamptz not null,
  entry_lag_hours         double precision,  -- first_seen_at − pool_created_at
  age_hours               double precision,
  latest_observed_at      timestamptz,
  quote_liquidity_usd     double precision,
  quote_balance           double precision,
  reserve_usd             double precision,
  volume_h24_usd          double precision,
  buys_h24                int,
  sells_h24               int,
  buyers_h24              int,
  change_24h_pct          double precision,
  change_24h_from         timestamptz,
  retention_pct           double precision,
  decay_7d_pct_per_day    double precision,
  decay_7d_r2             double precision,
  decay_7d_points         int,
  vlr                     double precision,
  state_now               text,
  state_24h               text,
  retention_24h_pct       double precision,
  state_7d                text,
  retention_7d_pct        double precision,
  state_30d               text,
  retention_30d_pct       double precision
);

alter table pool_metrics enable row level security;

-- Estado de um pool num instante, dada a observação escolhida (mesma ordem de regras do TS).
create or replace function ps_state(
  p_at timestamptz,
  p_snap_at timestamptz,
  p_quote_usd double precision,
  p_quote_bal double precision,
  p_buys int,
  p_sells int,
  p_initial_bal double precision,
  p_unavailable_at timestamptz,
  p_lp_completed boolean,
  p_lp_completed_at timestamptz
) returns text
language sql immutable as $$
  select case
    when p_lp_completed and p_lp_completed_at is not null and p_lp_completed_at <= p_at then 'MIGRATED'
    when p_unavailable_at is not null and p_unavailable_at <= p_at then 'UNAVAILABLE'
    when p_snap_at is null then 'UNKNOWN'
    when p_quote_usd is not null and p_quote_usd < 250 then 'DRAINED'
    when p_quote_bal is not null and p_initial_bal > 0 and p_quote_bal / p_initial_bal * 100 < 5 then 'DRAINED'
    when p_quote_usd is null and p_quote_bal is null then 'UNKNOWN'
    when p_buys is null and p_sells is null then 'UNKNOWN'
    when coalesce(p_buys, 0) + coalesce(p_sells, 0) = 0 then 'DORMANT'
    else 'ACTIVE'
  end
$$;

create or replace function refresh_pool_metrics() returns int
language plpgsql as $$
declare
  n int;
begin
  with base as (
    select p.*, now() as t_now
    from pools p
    where p.excluded_reason is null
  ),
  m as (
    select
      b.address,
      b.t_now,
      extract(epoch from (b.first_seen_at - b.pool_created_at)) / 3600 as entry_lag_hours,
      extract(epoch from (b.t_now - b.pool_created_at)) / 3600 as age_hours,
      l.observed_at as l_at, l.quote_liquidity_usd as l_q, l.quote_balance as l_bal, l.reserve_usd as l_res,
      l.volume_h24_usd as l_vol, l.buys_h24 as l_buys, l.sells_h24 as l_sells, l.buyers_h24 as l_buyers,
      s24.observed_at as s24_at, s24.quote_balance as s24_bal,
      d.slope, d.r2, d.pts, d.span_days,
      h1.observed_at as h1_at, h1.quote_liquidity_usd as h1_q, h1.quote_balance as h1_bal, h1.buys_h24 as h1_buys, h1.sells_h24 as h1_sells,
      h7.observed_at as h7_at, h7.quote_liquidity_usd as h7_q, h7.quote_balance as h7_bal, h7.buys_h24 as h7_buys, h7.sells_h24 as h7_sells,
      h30.observed_at as h30_at, h30.quote_liquidity_usd as h30_q, h30.quote_balance as h30_bal, h30.buys_h24 as h30_buys, h30.sells_h24 as h30_sells,
      b.initial_quote_balance, b.unavailable_at, b.launchpad_completed, b.launchpad_completed_at, b.pool_created_at
    from base b
    -- observação mais recente
    left join lateral (
      select * from pool_snapshots s where s.pool_address = b.address order by s.observed_at desc limit 1
    ) l on true
    -- observação mais próxima de (mais recente − 24 h), tolerância 2,4 h
    left join lateral (
      select * from pool_snapshots s
      where s.pool_address = b.address
        and l.observed_at is not null
        and s.observed_at between l.observed_at - interval '26.4 hours' and l.observed_at - interval '21.6 hours'
      order by abs(extract(epoch from s.observed_at - (l.observed_at - interval '24 hours'))) limit 1
    ) s24 on true
    -- tendência log-linear nos últimos 7 dias
    left join lateral (
      select
        regr_slope(ln(s.quote_balance), extract(epoch from s.observed_at) / 86400) as slope,
        regr_r2(ln(s.quote_balance), extract(epoch from s.observed_at) / 86400) as r2,
        count(*) as pts,
        extract(epoch from max(s.observed_at) - min(s.observed_at)) / 86400 as span_days
      from pool_snapshots s
      where s.pool_address = b.address and s.quote_balance > 0
        and s.observed_at >= b.t_now - interval '7 days' and s.observed_at <= b.t_now
    ) d on true
    -- horizontes a partir da criação: 24 h (±2,4 h), 7 d (±16,8 h), 30 d (±72 h)
    left join lateral (
      select * from pool_snapshots s
      where s.pool_address = b.address
        and s.observed_at between b.pool_created_at + interval '21.6 hours' and b.pool_created_at + interval '26.4 hours'
      order by abs(extract(epoch from s.observed_at - (b.pool_created_at + interval '24 hours'))) limit 1
    ) h1 on true
    left join lateral (
      select * from pool_snapshots s
      where s.pool_address = b.address
        and s.observed_at between b.pool_created_at + interval '151.2 hours' and b.pool_created_at + interval '184.8 hours'
      order by abs(extract(epoch from s.observed_at - (b.pool_created_at + interval '7 days'))) limit 1
    ) h7 on true
    left join lateral (
      select * from pool_snapshots s
      where s.pool_address = b.address
        and s.observed_at between b.pool_created_at + interval '27 days' and b.pool_created_at + interval '33 days'
      order by abs(extract(epoch from s.observed_at - (b.pool_created_at + interval '30 days'))) limit 1
    ) h30 on true
  )
  insert into pool_metrics as pm (
    pool_address, computed_at, entry_lag_hours, age_hours, latest_observed_at,
    quote_liquidity_usd, quote_balance, reserve_usd, volume_h24_usd, buys_h24, sells_h24, buyers_h24,
    change_24h_pct, change_24h_from, retention_pct,
    decay_7d_pct_per_day, decay_7d_r2, decay_7d_points, vlr,
    state_now, state_24h, retention_24h_pct, state_7d, retention_7d_pct, state_30d, retention_30d_pct
  )
  select
    m.address, m.t_now, m.entry_lag_hours, m.age_hours, m.l_at,
    m.l_q, m.l_bal, m.l_res, m.l_vol, m.l_buys, m.l_sells, m.l_buyers,
    -- variação 24 h: exige observação recente (≤ 4 h) e base > 0
    case when m.l_at >= m.t_now - interval '4 hours' and m.s24_bal > 0 and m.l_bal is not null
         then (m.l_bal - m.s24_bal) / m.s24_bal * 100 end,
    case when m.l_at >= m.t_now - interval '4 hours' and m.s24_bal > 0 and m.l_bal is not null then m.s24_at end,
    case when m.initial_quote_balance > 0 and m.l_bal is not null then m.l_bal / m.initial_quote_balance * 100 end,
    -- decay: ≥ 3 pontos cobrindo ≥ 25% da janela (1,75 dia)
    case when m.pts >= 3 and m.span_days >= 1.75 and m.slope is not null then (exp(m.slope) - 1) * 100 end,
    case when m.pts >= 3 and m.span_days >= 1.75 then m.r2 end,
    m.pts,
    case when m.l_q > 0 and m.l_vol is not null then m.l_vol / m.l_q end,
    -- estado atual: observação mais recente se tiver até 13 h (intervalo máximo de 12 h + folga)
    ps_state(m.t_now, case when m.l_at >= m.t_now - interval '13 hours' then m.l_at end,
             m.l_q, m.l_bal, m.l_buys, m.l_sells, m.initial_quote_balance, m.unavailable_at,
             m.launchpad_completed, m.launchpad_completed_at),
    case when m.pool_created_at is null then 'UNKNOWN'
         when m.pool_created_at + interval '24 hours' > m.t_now then 'NOT_REACHED'
         else ps_state(m.pool_created_at + interval '24 hours', m.h1_at, m.h1_q, m.h1_bal, m.h1_buys, m.h1_sells,
                       m.initial_quote_balance, m.unavailable_at, m.launchpad_completed, m.launchpad_completed_at) end,
    case when m.initial_quote_balance > 0 and m.h1_bal is not null then m.h1_bal / m.initial_quote_balance * 100 end,
    case when m.pool_created_at is null then 'UNKNOWN'
         when m.pool_created_at + interval '7 days' > m.t_now then 'NOT_REACHED'
         else ps_state(m.pool_created_at + interval '7 days', m.h7_at, m.h7_q, m.h7_bal, m.h7_buys, m.h7_sells,
                       m.initial_quote_balance, m.unavailable_at, m.launchpad_completed, m.launchpad_completed_at) end,
    case when m.initial_quote_balance > 0 and m.h7_bal is not null then m.h7_bal / m.initial_quote_balance * 100 end,
    case when m.pool_created_at is null then 'UNKNOWN'
         when m.pool_created_at + interval '30 days' > m.t_now then 'NOT_REACHED'
         else ps_state(m.pool_created_at + interval '30 days', m.h30_at, m.h30_q, m.h30_bal, m.h30_buys, m.h30_sells,
                       m.initial_quote_balance, m.unavailable_at, m.launchpad_completed, m.launchpad_completed_at) end,
    case when m.initial_quote_balance > 0 and m.h30_bal is not null then m.h30_bal / m.initial_quote_balance * 100 end
  from m
  on conflict (pool_address) do update set
    computed_at = excluded.computed_at, entry_lag_hours = excluded.entry_lag_hours, age_hours = excluded.age_hours,
    latest_observed_at = excluded.latest_observed_at, quote_liquidity_usd = excluded.quote_liquidity_usd,
    quote_balance = excluded.quote_balance, reserve_usd = excluded.reserve_usd, volume_h24_usd = excluded.volume_h24_usd,
    buys_h24 = excluded.buys_h24, sells_h24 = excluded.sells_h24, buyers_h24 = excluded.buyers_h24,
    change_24h_pct = excluded.change_24h_pct, change_24h_from = excluded.change_24h_from, retention_pct = excluded.retention_pct,
    decay_7d_pct_per_day = excluded.decay_7d_pct_per_day, decay_7d_r2 = excluded.decay_7d_r2,
    decay_7d_points = excluded.decay_7d_points, vlr = excluded.vlr, state_now = excluded.state_now,
    state_24h = excluded.state_24h, retention_24h_pct = excluded.retention_24h_pct,
    state_7d = excluded.state_7d, retention_7d_pct = excluded.retention_7d_pct,
    state_30d = excluded.state_30d, retention_30d_pct = excluded.retention_30d_pct;
  get diagnostics n = row_count;
  -- pools excluídos depois de entrar saem das métricas
  delete from pool_metrics pm using pools p where p.address = pm.pool_address and p.excluded_reason is not null;
  return n;
end
$$;
