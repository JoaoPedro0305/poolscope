/**
 * Confere a conexão do papel somente leitura do site (DATABASE_URL_WEB em .env.local):
 * deve ler as tabelas do site e ser recusado ao tentar escrever. Não imprime a URL.
 * Uso: npx tsx scripts/check-web-role.ts
 */
import postgres from "postgres";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* variáveis do ambiente */
}

async function main() {
  const url = process.env.DATABASE_URL_WEB;
  if (!url) throw new Error("DATABASE_URL_WEB ausente no .env.local");
  const u = new URL(url);
  console.log(`usuário: ${u.username} · host: ${u.hostname}:${u.port} · senha com ${decodeURIComponent(u.password).length} caracteres`);
  const sql = postgres(url, { prepare: false, max: 1, ssl: "require", connect_timeout: 15 });
  try {
    const [r] = await sql`
      select current_user as usr,
             (select count(*) from pools)::int as pools,
             (select count(*) from pool_metrics)::int as metrics,
             (select count(*) from collection_runs)::int as runs`;
    console.log(`leitura ok como ${r.usr}: ${r.pools} pools, ${r.metrics} métricas, ${r.runs} rodadas`);
    try {
      await sql`update tokens set symbol = symbol where false`;
      console.log("ATENÇÃO: o papel conseguiu executar UPDATE (não deveria)");
      process.exitCode = 1;
    } catch {
      console.log("escrita recusada, como esperado");
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((e) => {
  console.error("falhou:", e instanceof Error ? e.message : e);
  process.exit(1);
});
