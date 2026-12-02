-- Monitoramento do tamanho do banco (limite de 500 MB do plano grátis) e da poda.
alter table collection_runs add column if not exists db_bytes bigint;
alter table collection_runs add column if not exists snapshots_pruned int;
