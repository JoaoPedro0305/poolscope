/**
 * Solana Action "Check this pool": o Blink mostra o cartão do pool (imagem + resumo) e
 * dois botões: abrir a análise completa e checar outro pool pelo endereço.
 * Nada é assinado nem pago; a Action só leva o usuário à análise.
 */
import { getPoolCard } from "@/lib/pool-card";
import { json, originOf, preflight, SOLANA_ADDRESS, type ActionGetResponse } from "@/lib/solana-actions";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ address: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { address } = await params;
  const origin = originOf(req);
  if (!SOLANA_ADDRESS.test(address)) return json({ message: "Invalid pool address" }, 400);
  const card = await getPoolCard(address);
  const body: ActionGetResponse = {
    type: "action",
    icon: `${origin}/api/og/pool/${address}`,
    title: card ? `${card.name} · PoolScope` : "PoolScope",
    description: card
      ? `${card.headline} ${card.lines.join(". ")}. Data: CoinGecko on-chain API.`
      : "PoolScope does not track this pool. It follows new Solana pools that open with at least $12.5k of real SOL/USDC/USDT.",
    label: "Open analysis",
    links: {
      actions: [
        { type: "external-link", label: "Open full analysis", href: `${origin}/api/actions/pool/${address}?go=1` },
        {
          type: "external-link",
          label: "Check another pool",
          href: `${origin}/api/actions/pool/{pool}?go=1`,
          parameters: [{ name: "pool", label: "Solana pool address", required: true }],
        },
      ],
    },
  };
  return json(body);
}

/** Botões external-link: a resposta diz ao cliente qual página abrir. */
export async function POST(req: Request, { params }: Ctx) {
  const { address } = await params;
  const origin = originOf(req);
  if (!SOLANA_ADDRESS.test(address)) return json({ message: "Invalid pool address" }, 400);
  return json({ type: "external-link", externalLink: `${origin}/pools/${address}` });
}

export const OPTIONS = preflight;
