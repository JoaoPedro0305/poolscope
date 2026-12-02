import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, Panel, SourceLine, Stat, StateBadge } from "@/components/ui";
import { WalletConnect } from "@/components/wallet-connect";
import { fmtAge, fmtNum, fmtUsd, shortAddr } from "@/lib/format";
import { checkWallet, type WalletToken } from "@/lib/wallet-check";

export const metadata: Metadata = { title: "Check a Wallet" };
export const dynamic = "force-dynamic";

const FLAG: Record<WalletToken["flag"], { label: string; color: string }> = {
  serial_puller: { label: "Developer pulled liquidity before", color: "var(--series-2)" },
  drained: { label: "Pool drained", color: "var(--st-drained)" },
  tracked_ok: { label: "Tracked, no flag", color: "var(--st-active)" },
  untracked: { label: "Not tracked by PoolScope", color: "var(--muted)" },
};

export default async function WalletPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { address } = await searchParams;
  const wallet = address?.trim();
  const result = wallet ? await checkWallet(wallet) : null;
  const r = result?.ok ? result.report : null;
  const flagged = r ? r.tokens.filter((t) => t.flag === "serial_puller" || t.flag === "drained") : [];
  const flaggedValue = flagged.reduce((a, t) => a + (t.valueUsd ?? 0), 0);
  const tracked = r ? r.tokens.filter((t) => t.tracked) : [];

  return (
    <div className="fade-in">
      <PageHeader
        title="Check a Wallet"
        lede="See which tokens in a Solana wallet came from developers who have already pulled liquidity from other pools, and which of their pools are already drained."
      />

      <Panel>
        <WalletConnect initial={wallet} />
      </Panel>

      {result && !result.ok && <p className="mt-6 rounded-md border border-line-strong bg-surface-2 px-4 py-3 text-sm text-ink-2">{result.error}</p>}

      {r && (
        <>
          {r.walletPulls > 0 && (
            <p className="mt-6 rounded-md border px-4 py-3 text-sm text-ink" style={{ borderColor: "var(--series-2)", background: "rgba(217, 89, 38, 0.08)" }}>
              This wallet is itself the developer of tokens whose liquidity it pulled from{" "}
              <span className="num">{fmtNum(r.walletPulls)}</span> tracked pool{r.walletPulls === 1 ? "" : "s"}.{" "}
              <Link href={`/pools?dev=${r.wallet}&sort=age&dir=asc`} className="underline hover:text-ink-2">
                See those pools
              </Link>
              .
            </p>
          )}

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-6 rounded-lg border border-line bg-surface px-4 py-5 sm:px-5 md:grid-cols-4">
            <Stat label="Wallet" value={<span className="text-base">{shortAddr(r.wallet)}</span>} note={`${fmtNum(r.holdings)} Solana holdings`} />
            <Stat label="Total value" value={fmtUsd(r.totalValueUsd)} note="as CoinGecko prices it" />
            <Stat label="Tokens PoolScope tracks" value={fmtNum(tracked.length)} note="new pools with $12.5k+ real liquidity" />
            <Stat
              label="Flagged tokens"
              value={fmtNum(flagged.length)}
              note={flagged.length ? (flaggedValue > 0 ? `${fmtUsd(flaggedValue)} held in them` : "no market value left in them") : "none of the tracked ones"}
            />
          </dl>

          <Panel className="mt-6" title="Holdings" subtitle="Flagged tokens first. A flag records what happened to other pools; it is not a verdict on the token.">
            {r.tokens.length ? (
              <div className="-mx-4 overflow-x-auto sm:mx-0">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted">
                      <th className="py-2 pl-4 pr-3 font-normal sm:pl-0">Token</th>
                      <th className="px-3 py-2 text-right font-normal">Value</th>
                      <th className="px-3 py-2 font-normal">What PoolScope knows</th>
                      <th className="px-3 py-2 font-normal">Its pools</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.tokens.slice(0, 200).map((t) => (
                      <tr key={t.address} className="border-b border-line align-top last:border-0">
                        <td className="py-2.5 pl-4 pr-3 sm:pl-0">
                          <div className="font-medium text-ink">{t.symbol ?? shortAddr(t.address)}</div>
                          <div className="num text-xs text-muted" title={t.address}>
                            {shortAddr(t.address)}
                          </div>
                        </td>
                        <td className="num px-3 py-2.5 text-right text-ink">{fmtUsd(t.valueUsd)}</td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
                            <span className="inline-block size-2 rounded-full" style={{ background: FLAG[t.flag].color }} />
                            {FLAG[t.flag].label}
                          </span>
                          {t.flag === "serial_puller" && t.developer && (
                            <div className="mt-0.5 text-xs text-muted">
                              developer{" "}
                              <Link href={`/pools?dev=${t.developer}&sort=age&dir=asc`} className="num underline hover:text-ink-2">
                                {shortAddr(t.developer)}
                              </Link>{" "}
                              pulled {fmtNum(t.developerPulls)} pool{t.developerPulls === 1 ? "" : "s"}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {t.pools.length ? (
                            <ul className="space-y-1">
                              {t.pools.slice(0, 3).map((p) => (
                                <li key={p.address} className="flex flex-wrap items-center gap-x-2 text-xs">
                                  <Link href={`/pools/${p.address}`} className="text-ink hover:underline">
                                    {p.name ?? shortAddr(p.address)}
                                  </Link>
                                  <StateBadge state={p.state} />
                                  {p.drainCause === "lp_removal" && p.minutesToPull !== null && (
                                    <span className="text-muted">pulled {fmtAge(p.minutesToPull / 60)} after launch</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-xs text-muted">–</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>This wallet holds no SPL tokens on Solana.</Empty>
            )}
            <SourceLine>
              Balances: CoinGecko <code>/onchain/wallets/&#123;address&#125;/balances</code>, cached for 5 minutes. Developer history and pool states:
              PoolScope&apos;s own records of pools that opened with at least $12.5k of real liquidity since December 1, 2026. Most small or older
              tokens are not tracked and show no flag either way.
            </SourceLine>
          </Panel>
        </>
      )}

      {!wallet && (
        <p className="mt-6 text-sm text-ink-2">
          Try a wallet from the{" "}
          <Link href="/pullers" className="underline hover:text-ink">
            Serial Pullers
          </Link>{" "}
          list to see the flags in action.
        </p>
      )}
    </div>
  );
}
