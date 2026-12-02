-- Liquidez verificável calculada pelo PoolScope: saldo da cotação × preço da cotação.
-- Motivo (02/12/2026): o campo quote_token_liquidity_usd da API divergia do saldo em 3,9% das
-- leituras (151 pools): valores presos em pools já drenados (US$ 109 mil com 0,000000005 SOL),
-- inflados (US$ 3,19 mi contra US$ 69 mil) e um caso de US$ 500 mi com 0,06 USDC.
-- O valor da API fica guardado em api_quote_liquidity_usd.

alter table pool_snapshots add column if not exists api_quote_liquidity_usd double precision;

update pool_snapshots set
  api_quote_liquidity_usd = quote_liquidity_usd,
  quote_liquidity_usd = case when quote_balance is not null and quote_price_usd is not null
                             then quote_balance * quote_price_usd end
where api_quote_liquidity_usd is null;

-- Valores iniciais e mais recentes dos pools a partir das leituras recalculadas.
update pools p set initial_quote_liquidity_usd = f.q
from (select distinct on (pool_address) pool_address, quote_liquidity_usd as q
      from pool_snapshots order by pool_address, observed_at) f
where f.pool_address = p.address;

update pools p set last_quote_liquidity_usd = l.q
from (select distinct on (pool_address) pool_address, quote_liquidity_usd as q
      from pool_snapshots order by pool_address, observed_at desc) l
where l.pool_address = p.address;

-- Pools AMM que não teriam passado no critério de entrada com o valor recalculado.
update pools p set excluded_reason = 'failed_entry_recomputed', excluded_at = now()
from (select distinct on (pool_address) pool_address, quote_liquidity_usd as q, reserve_usd
      from pool_snapshots order by pool_address, observed_at) f
where f.pool_address = p.address and p.universe = 'amm' and p.excluded_reason is null
  and (f.q is null or f.q < 12500 or (f.reserve_usd > 0 and f.q / f.reserve_usd < 0.2));

select refresh_pool_metrics();
select refresh_drain_metrics();
