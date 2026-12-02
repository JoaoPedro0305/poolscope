-- PoolScope: schema inicial.
-- Todas as tabelas ficam com RLS ligado e SEM policies: a API pública do Supabase
-- (anon/authenticated) não lê nem escreve nada. O app e o coletor acessam via
-- conexão Postgres direta no servidor.

create table if not exists tokens (
  address            text primary key,
  symbol             text,
  name               text,
  decimals           int,
  coingecko_coin_id  text,
  gt_score           double precision,
  holders_count      int,
  mint_authority     text,
  freeze_authority   text,
  is_honeypot        boolean,
  developer_holding_percentage double precision,
  info               jsonb,
  info_updated_at    timestamptz,
  updated_at         timestamptz not null default now()
);

create table if not exists pools (
  address               text primary key,
  name                  text,
  dex_id                text not null,
  base_token_address    text references tokens(address),
  quote_token_address   text references tokens(address),
  pool_created_at       timestamptz,
  -- como o pool entrou no universo: 'amm' (piso de liquidez), 'curve_sample' (amostra de launchpad), 'manual'
  universe              text not null check (universe in ('amm', 'curve_sample', 'manual')),
  first_seen_at         timestamptz not null default now(),
  initial_reserve_usd   double precision,
  initial_observed_at   timestamptz,
  -- launchpad (curvas)
  launchpad_completed     boolean,
  launchpad_completed_at  timestamptz,
  migrated_to_pool        text,
  -- acompanhamento
  tier                  text not null default 'young' check (tier in ('young', 'mature', 'cold')),
  last_seen_at          timestamptz,
  missing_streak        int not null default 0,
  unavailable_at        timestamptz,
  updated_at            timestamptz not null default now()
);
create index if not exists pools_created_idx on pools (pool_created_at);
create index if not exists pools_dex_idx on pools (dex_id);
create index if not exists pools_tier_idx on pools (tier, last_seen_at);

create table if not exists collection_runs (
  id            bigserial primary key,
  kind          text not null,            -- discover | snapshot | backfill | ...
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  api_calls     int not null default 0,
  pools_seen    int not null default 0,
  pools_new     int not null default 0,
  errors        int not null default 0,
  error_sample  text
);

create table if not exists pool_snapshots (
  pool_address        text not null references pools(address) on delete cascade,
  observed_at         timestamptz not null,
  reserve_usd         double precision,
  quote_price_usd     double precision,   -- permite separar queda de liquidez de queda do SOL
  base_price_usd      double precision,
  fdv_usd             double precision,
  market_cap_usd      double precision,
  volume_m5_usd       double precision,
  volume_h1_usd       double precision,
  volume_h6_usd       double precision,
  volume_h24_usd      double precision,
  buys_h1             int,
  sells_h1            int,
  buys_h24            int,
  sells_h24           int,
  buyers_h24          int,
  sellers_h24         int,
  price_change_h1     double precision,
  price_change_h24    double precision,
  graduation_percentage double precision,
  source              text not null,      -- endpoint de origem
  run_id              bigint references collection_runs(id) on delete set null,
  primary key (pool_address, observed_at)
);
create index if not exists pool_snapshots_observed_idx on pool_snapshots (observed_at);

create table if not exists liquidity_events (
  id                  text primary key,   -- id da API
  pool_address        text not null references pools(address) on delete cascade,
  block_timestamp     timestamptz not null,
  kind                text not null,      -- add | remove (conforme a API)
  base_token_amount   double precision,
  quote_token_amount  double precision,
  base_price_usd      double precision,
  quote_price_usd     double precision,
  value_usd           double precision,
  tx_hash             text,
  from_address        text
);
create index if not exists liquidity_events_pool_idx on liquidity_events (pool_address, block_timestamp);

create table if not exists pool_ohlcv (
  pool_address  text not null references pools(address) on delete cascade,
  timeframe     text not null check (timeframe in ('day', 'hour')),
  ts            timestamptz not null,
  open          double precision,
  high          double precision,
  low           double precision,
  close         double precision,
  volume_usd    double precision,
  primary key (pool_address, timeframe, ts)
);

create table if not exists api_calls (
  id           bigserial primary key,
  at           timestamptz not null,
  endpoint     text not null,             -- caminho com endereços substituídos por :addr
  status       int,
  duration_ms  int,
  attempt      int not null,
  run_id       bigint references collection_runs(id) on delete set null
);
create index if not exists api_calls_at_idx on api_calls (at);

alter table tokens            enable row level security;
alter table pools             enable row level security;
alter table collection_runs   enable row level security;
alter table pool_snapshots    enable row level security;
alter table liquidity_events  enable row level security;
alter table pool_ohlcv        enable row level security;
alter table api_calls         enable row level security;
