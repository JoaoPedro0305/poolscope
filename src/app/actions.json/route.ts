/**
 * actions.json: diz aos clientes de Blinks que os links /pools/<endereço> do PoolScope
 * têm uma Solana Action correspondente em /api/actions/pool/<endereço>.
 */
import { json, preflight } from "@/lib/solana-actions";

export function GET() {
  return json({
    rules: [
      { pathPattern: "/pools/*", apiPath: "/api/actions/pool/*" },
      { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
    ],
  });
}

export const OPTIONS = preflight;
