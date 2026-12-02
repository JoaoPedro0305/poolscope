/**
 * Resumo de um pool para cartões de compartilhamento (imagem OG e Solana Action).
 * Só leitura; usa as mesmas métricas da página do pool.
 */
import "server-only";
import { getDb } from "./db";
import { dexName, fmtAge, fmtNum, fmtUsd } from "./format";

export interface PoolCard {
  address: string;
  name: string;
  dex: string;
  ageHours: number | null;
  quoteLiquidityUsd: number | null;
  state: string | null;
  drainCause: string | null;
  minutesToFirstPull: number | null;
  devPriorPulls: number | null;
  excluded: string | null;
  /** Uma frase com o que mais importa sobre o pool, baseada só nos dados. */
  headline: string;
  lines: string[];
}

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function getPoolCard(address: string): Promise<PoolCard | null> {
  if (!ADDRESS.test(address)) return null;
  const sql = getDb();
  const [r] = await sql`
    select p.address, p.name, p.dex_id, p.excluded_reason,
           extract(epoch from (now() - p.pool_created_at)) / 3600 as age_hours, m.quote_liquidity_usd, m.state_now, m.drain_cause, m.minutes_to_first_remove, m.dev_prior_pulls
    from pools p left join pool_metrics m on m.pool_address = p.address
    where p.address = ${address}`;
  if (!r) return null;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const card: PoolCard = {
    address: r.address,
    name: r.name ?? `${address.slice(0, 6)}…`,
    dex: dexName(r.dex_id),
    ageHours: num(r.age_hours),
    quoteLiquidityUsd: num(r.quote_liquidity_usd),
    state: r.state_now,
    drainCause: r.drain_cause,
    minutesToFirstPull: num(r.minutes_to_first_remove),
    devPriorPulls: num(r.dev_prior_pulls),
    excluded: r.excluded_reason,
    headline: "",
    lines: [],
  };

  if (card.excluded) {
    card.headline = "Excluded: the reported liquidity did not match real money in the pool.";
  } else if (card.state === "DRAINED" && card.drainCause === "lp_removal") {
    card.headline = `Liquidity pulled by its provider${card.minutesToFirstPull !== null ? `, first withdrawal ${fmtAge(card.minutesToFirstPull / 60)} after launch` : ""}.`;
  } else if (card.state === "DRAINED") {
    card.headline = card.drainCause === "sell_off" ? "Drained by selling, not by a provider withdrawal." : "Drained; cause not determined.";
  } else if (card.devPriorPulls !== null && card.devPriorPulls > 0) {
    card.headline = `Its developer had already pulled liquidity from ${fmtNum(card.devPriorPulls)} other pool${card.devPriorPulls === 1 ? "" : "s"} before this launch.`;
  } else if (card.state === "ACTIVE") {
    card.headline = "Still holds liquidity and trades. No earlier pull by its developer on record.";
  } else {
    card.headline = "Tracked by PoolScope.";
  }

  card.lines = [
    `${card.dex}${card.ageHours !== null ? ` · ${fmtAge(card.ageHours)} old` : ""}`,
    `Verifiable liquidity ${fmtUsd(card.quoteLiquidityUsd)} (SOL/USDC/USDT side)`,
    `State: ${(card.state ?? "unknown").toLowerCase()}`,
  ];
  return card;
}
