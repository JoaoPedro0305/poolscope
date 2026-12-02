-- Pools excluídos da análise ficam no banco, com o motivo (ex. liquidez fabricada).
alter table pools add column if not exists excluded_reason text;
alter table pools add column if not exists excluded_at timestamptz;
-- Contagem de candidatos por veredito de entrada em cada rodada.
alter table collection_runs add column if not exists entry_verdicts jsonb;
create index if not exists pools_active_idx on pools (tier, last_seen_at) where unavailable_at is null and excluded_reason is null;
