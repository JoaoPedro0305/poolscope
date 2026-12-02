-- Papel somente leitura para o site publicado (Vercel). Assim a URL guardada na Vercel
-- não dá acesso de escrita nem de superusuário ao banco. A senha é definida pelo dono
-- do projeto no SQL Editor (alter role poolscope_web with login password '...').

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'poolscope_web') then
    create role poolscope_web nologin;
  end if;
end $$;

grant usage on schema public to poolscope_web;
grant select on pools, pool_metrics, pool_snapshots, tokens, liquidity_events, collection_runs to poolscope_web;

-- As tabelas têm RLS sem policies (bloqueio da API pública). Este papel precisa de
-- policies de leitura explícitas; anon e authenticated continuam sem acesso.
do $$
declare t text;
begin
  foreach t in array array['pools', 'pool_metrics', 'pool_snapshots', 'tokens', 'liquidity_events', 'collection_runs'] loop
    execute format('drop policy if exists web_read on %I', t);
    execute format('create policy web_read on %I for select to poolscope_web using (true)', t);
  end loop;
end $$;
