/**
 * "Check my wallet": cruza os tokens de uma carteira Solana (saldos da CoinGecko) com o que o
 * PoolScope sabe sobre cada token: o desenvolvedor já retirou liquidez de outros pools? O pool
 * deste token foi drenado? Nenhuma consulta é guardada; só leitura.
 */
import "server-only";
import { unstable_cache } from "next/cache";
import { coingeckoFromEnv, CoinGeckoError, type WalletBalance } from "./coingecko";
import { getDb } from "./db";
import { num } from "./normalize";

export const WALLET_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface WalletToken {
  address: string;
  symbol: string | null;
  name: string | null;
  balance: number | null;
  valueUsd: number | null;
  tracked: boolean;
  developer: string | null;
  /** Pools acompanhados que o desenvolvedor deste token esvaziou (qualquer momento). */
  developerPulls: number;
  pools: { address: string; name: string | null; state: string | null; drainCause: string | null; minutesToPull: number | null }[];
  flag: "serial_puller" | "drained" | "tracked_ok" | "untracked";
}

export interface WalletReport {
  wallet: string;
  totalValueUsd: number | null;
  holdings: number;
  tokens: WalletToken[];
  /** A própria carteira aparece como desenvolvedora que retirou liquidez? */
  walletPulls: number;
  fetchedAt: string;
}

export type WalletResult = { ok: true; report: WalletReport } | { ok: false; error: string };

async function fetchBalances(wallet: string): Promise<{ total: number | null; balances: WalletBalance[] }> {
  const { api } = coingeckoFromEnv();
  const r = await api.walletBalances(wallet);
  const a = r.data.attributes;
  return { total: num(a.total_value_usd), balances: (a.balances ?? []).filter((b) => b.network === "solana") };
}

// Cache entre pedidos (Vercel data cache): 1 chamada à API por carteira a cada 5 minutos.
const cachedBalances = unstable_cache(fetchBalances, ["wallet-balances-v2"], { revalidate: 300 });

export async function checkWallet(wallet: string): Promise<WalletResult> {
  if (!WALLET_RE.test(wallet)) return { ok: false, error: "That is not a valid Solana address." };
  if (!process.env.COINGECKO_API_KEY) return { ok: false, error: "Wallet checks are not configured on this deployment." };

  let total: number | null;
  let balances: WalletBalance[];
  try {
    ({ total, balances } = await cachedBalances(wallet));
  } catch (e) {
    console.error("[wallet-check]", e instanceof Error ? e.message.slice(0, 300) : e);
    const msg = e instanceof CoinGeckoError && e.status === 404 ? "No balances found for this wallet." : "Could not read this wallet's balances right now.";
    return { ok: false, error: msg };
  }

  const spl = balances.filter((b) => b.token_type !== "native" && WALLET_RE.test(b.address));
  const addrs = spl.map((b) => b.address).slice(0, 500);
  const sql = getDb();
  const rows = addrs.length
    ? await sql`
        select t.address, t.developer_address,
               (select count(*)::int from pool_metrics m2 join pools p2 on p2.address = m2.pool_address
                 where t.developer_address is not null and m2.developer_address = t.developer_address
                   and m2.drain_cause = 'lp_removal' and p2.universe = 'amm' and p2.excluded_reason is null) as dev_pulls,
               coalesce((select json_agg(json_build_object('address', p.address, 'name', p.name, 'state', m.state_now,
                                                           'drainCause', m.drain_cause, 'minutesToPull', m.minutes_to_first_remove)
                                         order by p.pool_created_at)
                          from pools p join pool_metrics m on m.pool_address = p.address
                          where p.base_token_address = t.address and p.excluded_reason is null), '[]') as pools
        from tokens t where t.address in ${sql(addrs)}`
    : [];
  const byAddr = new Map(rows.map((r) => [r.address as string, r]));
  const [{ pulls: walletPulls }] = await sql`
    select count(*)::int as pulls from pool_metrics m join pools p on p.address = m.pool_address
    where m.developer_address = ${wallet} and m.drain_cause = 'lp_removal' and p.universe = 'amm' and p.excluded_reason is null`;

  const tokens: WalletToken[] = spl.map((b) => {
    const r = byAddr.get(b.address);
    const pools = (r?.pools ?? []) as WalletToken["pools"];
    const developerPulls = Number(r?.dev_pulls ?? 0);
    const tracked = !!r && (pools.length > 0 || !!r.developer_address);
    const drained = pools.some((p) => p.state === "DRAINED");
    const flag: WalletToken["flag"] = developerPulls > 0 ? "serial_puller" : drained ? "drained" : tracked ? "tracked_ok" : "untracked";
    return {
      address: b.address,
      symbol: b.symbol,
      name: b.name,
      balance: num(b.balance),
      valueUsd: num(b.value_usd),
      tracked,
      developer: r?.developer_address ?? null,
      developerPulls,
      pools,
      flag,
    };
  });
  const order = { serial_puller: 0, drained: 1, tracked_ok: 2, untracked: 3 } as const;
  tokens.sort((a, b) => order[a.flag] - order[b.flag] || (b.valueUsd ?? 0) - (a.valueUsd ?? 0));

  return {
    ok: true,
    report: {
      wallet,
      totalValueUsd: total,
      holdings: balances.length,
      tokens,
      walletPulls: Number(walletPulls),
      fetchedAt: new Date().toISOString(),
    },
  };
}
