import postgres from "postgres";

let instance: postgres.Sql | null = null;

/**
 * Conexão Postgres (somente servidor). Usa o pooler do Supabase em modo
 * transação, que não suporta prepared statements: prepare=false.
 */
export function getDb(): postgres.Sql {
  if (typeof window !== "undefined") throw new Error("Banco só no servidor.");
  if (instance) return instance;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL ausente.");
  instance = postgres(url, {
    prepare: false,
    max: Number(process.env.DB_POOL_MAX) || 5,
    idle_timeout: 20,
    connect_timeout: 15,
    ssl: "require",
  });
  return instance;
}

export async function closeDb() {
  if (instance) {
    await instance.end({ timeout: 5 });
    instance = null;
  }
}
