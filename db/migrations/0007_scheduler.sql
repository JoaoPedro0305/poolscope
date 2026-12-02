-- Agendamento confiável: o pg_cron do Supabase dispara o workflow "collect" do GitHub
-- a cada 10 minutos via API (workflow_dispatch). O token fica no Vault, criado pelo
-- dono do projeto; nenhum arquivo do repositório o contém.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function trigger_collect_workflow() returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  tok text;
  req bigint;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if tok is null or tok = '' then
    raise notice 'github_dispatch_token ausente no Vault; disparo ignorado';
    return null;
  end if;
  select net.http_post(
    url := 'https://api.github.com/repos/JoaoPedro0305/poolscope/actions/workflows/collect.yml/dispatches',
    body := jsonb_build_object('ref', 'main'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || tok,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'poolscope-scheduler',
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 10000
  ) into req;
  return req;
end
$$;

-- Nenhuma função do PoolScope pode ser chamada pela API pública (/rest/v1/rpc).
revoke execute on function trigger_collect_workflow() from public, anon, authenticated;
revoke execute on function refresh_pool_metrics() from public, anon, authenticated;
revoke execute on function ps_state(timestamptz, timestamptz, double precision, double precision, int, int, double precision, timestamptz, boolean, timestamptz) from public, anon, authenticated;

-- Reagenda sem duplicar.
select cron.unschedule(jobid) from cron.job where jobname = 'poolscope-collect';
select cron.schedule('poolscope-collect', '*/10 * * * *', $$select trigger_collect_workflow()$$);

-- Endurecimento (avisos do linter de segurança do Supabase):
alter function ps_state(timestamptz, timestamptz, double precision, double precision, int, int, double precision, timestamptz, boolean, timestamptz) set search_path = public;
alter function refresh_pool_metrics() set search_path = public;
drop extension if exists pg_net;
create extension pg_net with schema extensions;
