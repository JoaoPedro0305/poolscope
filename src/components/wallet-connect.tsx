"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type SolanaProvider = {
  isPhantom?: boolean;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: { toString(): string } }>;
};

function provider(): SolanaProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { phantom?: { solana?: SolanaProvider }; solana?: SolanaProvider };
  return w.phantom?.solana ?? w.solana ?? null;
}

const field =
  "w-full rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-strong focus:outline-none";

/**
 * Conecta uma carteira Solana (Phantom ou compatível) só para ler o endereço público.
 * Nada é assinado; o endereço vai na URL para a página buscar os saldos.
 */
export function WalletConnect({ initial }: { initial?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect() {
    setMsg(null);
    const p = provider();
    if (!p) {
      setMsg("No Solana wallet extension found. Paste an address instead.");
      return;
    }
    setBusy(true);
    try {
      const { publicKey } = await p.connect();
      const addr = publicKey.toString();
      setValue(addr);
      router.push(`/wallet?address=${addr}`);
    } catch {
      setMsg("The wallet did not share an address.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          const a = value.trim();
          if (a) router.push(`/wallet?address=${a}`);
        }}
      >
        <input name="address" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Solana wallet address" className={`${field} num`} />
        <button type="submit" className="shrink-0 rounded-md bg-ink px-4 py-2 text-sm font-medium text-page hover:bg-ink-2">
          Check
        </button>
        <button
          type="button"
          onClick={connect}
          disabled={busy}
          className="shrink-0 rounded-md border border-line-strong px-4 py-2 text-sm text-ink hover:bg-surface-3 disabled:opacity-60"
        >
          {busy ? "Connecting…" : "Connect wallet"}
        </button>
      </form>
      <p className="mt-2 text-xs text-muted">
        Connecting only reads your public address. PoolScope never asks you to sign anything and does not store the addresses it checks.
      </p>
      {msg && <p className="mt-2 text-xs text-ink-2">{msg}</p>}
    </div>
  );
}
