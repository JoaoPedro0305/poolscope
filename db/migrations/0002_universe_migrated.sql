-- Pools de destino de curvas graduadas entram como universo 'migrated'.
alter table pools drop constraint if exists pools_universe_check;
alter table pools add constraint pools_universe_check check (universe in ('amm', 'curve_sample', 'migrated', 'manual'));
alter table pools add column if not exists migrated_from_pool text;
alter table pools add column if not exists last_reserve_usd double precision;
