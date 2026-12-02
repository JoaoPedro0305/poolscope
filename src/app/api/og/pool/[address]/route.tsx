import { ImageResponse } from "next/og";
import { getPoolCard } from "@/lib/pool-card";

export const runtime = "nodejs";
export const revalidate = 600;

const C = {
  page: "#0d0d0d",
  surface: "#161615",
  border: "rgba(255,255,255,0.10)",
  text: "#f0efec",
  text2: "#c3c2b7",
  muted: "#898781",
  accent: "#3987e5",
  warn: "#d95926",
};

/** Cartão 1200x630 de um pool, para Open Graph e para o ícone da Solana Action. */
export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const card = await getPoolCard(address);
  const warn =
    !!card &&
    (card.excluded !== null || (card.state === "DRAINED" && card.drainCause === "lp_removal") || (card.devPriorPulls ?? 0) > 0);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.page, color: C.text, padding: "56px 64px", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, color: C.text2, fontSize: 28 }}>
          <div style={{ width: 28, height: 28, borderRadius: 14, border: `3px solid ${C.text}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 8, height: 8, borderRadius: 4, background: C.accent }} />
          </div>
          PoolScope · liquidity survival on Solana
        </div>
        {card ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: 48, flexGrow: 1 }}>
            <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1 }}>{card.name}</div>
            <div style={{ display: "flex", marginTop: 32, padding: "24px 28px", borderRadius: 16, background: C.surface, border: `2px solid ${warn ? C.warn : C.border}`, fontSize: 34, lineHeight: 1.35 }}>
              {card.headline}
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 28, gap: 8, fontSize: 28, color: C.text2 }}>
              {card.lines.map((l) => (
                <div key={l}>{l}</div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", marginTop: 64, fontSize: 48 }}>Pool not tracked by PoolScope.</div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", color: C.muted, fontSize: 22, marginTop: 20 }}>
          <span>poolscope-eosin.vercel.app</span>
          <span>Data: CoinGecko on-chain API</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
