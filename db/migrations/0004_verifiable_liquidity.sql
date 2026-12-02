-- Liquidez verificável: composição do pool (include_composition).
-- reserve_in_usd soma os dois lados avaliados pelo preço do próprio pool, então um token
-- sem mercado pode "valer" milhões. O lado da moeda de cotação (SOL/USDC/USDT) é dinheiro real.
alter table pool_snapshots add column if not exists base_liquidity_usd double precision;
alter table pool_snapshots add column if not exists quote_liquidity_usd double precision;
alter table pool_snapshots add column if not exists base_balance double precision;
alter table pool_snapshots add column if not exists quote_balance double precision;
alter table pools add column if not exists initial_quote_liquidity_usd double precision;
alter table pools add column if not exists initial_quote_balance double precision;
alter table pools add column if not exists last_quote_liquidity_usd double precision;
