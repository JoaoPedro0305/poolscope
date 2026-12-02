import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Documentation" };

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-line pt-8 pb-4 first:border-0 first:pt-0">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2">{children}</div>
    </section>
  );
}

function T({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-muted">
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line align-top last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`py-2 pr-4 ${j === 0 ? "text-ink" : "text-ink-2"}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const C = ({ children }: { children: ReactNode }) => <code className="break-words rounded bg-surface-3 px-1 py-0.5 font-mono text-[13px] text-ink">{children}</code>;

const TOC = [
  ["liquidity", "Verifiable liquidity"],
  ["universe", "Which pools are tracked"],
  ["cadence", "How often pools are read"],
  ["indicators", "Indicators"],
  ["states", "States and survival"],
  ["pulls", "Liquidity pulls"],
  ["developers", "Developer history"],
  ["backfill", "Why there is no backfill"],
  ["labels", "Pool Health Analysis"],
  ["api", "How the CoinGecko API is used"],
  ["limits", "Known limitations"],
];

export default function DocsPage() {
  return (
    <div className="fade-in">
      <PageHeader title="Documentation" lede="How every number on PoolScope is produced, what it leaves out, and when it refuses to give a number at all." />
      <div className="grid gap-10 lg:grid-cols-[200px_1fr]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-8 space-y-1.5 text-sm">
            {TOC.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="text-ink-2 hover:text-ink">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="min-w-0 max-w-3xl">
          <Section id="liquidity" title="Verifiable liquidity">
            <p>
              The API field <C>reserve_in_usd</C> adds up both sides of a pool and values the base token at the pool&apos;s own price. A token
              with no outside market can therefore report millions. On the first collection day we found pools with $167k of reported reserve and
              $1.4k in SOL, and concentrated-liquidity pools reporting up to $73 billion against exactly 15,000 USDC.
            </p>
            <p>
              PoolScope measures the <strong className="text-ink">quote side</strong> instead: the SOL, USDC or USDT in the pool, read with{" "}
              <C>include_composition=true</C>. Changes, retention and decay use the quote-side <em>balance in units</em>, so a move in the SOL
              price is never read as liquidity leaving.
            </p>
            <p>
              The USD value of that side is computed by PoolScope as balance × quote price. The API&apos;s own <C>quote_token_liquidity_usd</C>{" "}
              disagreed with the balance in 3.9% of readings on December 2 (stale values on drained pools, values inflated up to 46×, and one pool
              reporting $500 million against 0.06 USDC), so it is kept only for audit. Re-checking entry with the computed value excluded 29 pools
              that had been admitted.
            </p>
          </Section>

          <Section id="universe" title="Which pools are tracked">
            <T
              head={["Set", "How a pool gets in"]}
              rows={[
                [
                  "New AMM pools",
                  <>
                    Created on an AMM, CLMM or DLMM DEX. The megafilter (reserve ≥ $25k) proposes candidates; a fresh read with composition then
                    requires a SOL/USDC/USDT quote, at least <strong className="text-ink">$12.5k</strong> on the quote side, and a quote side of at
                    least <strong className="text-ink">20%</strong> of the reported reserve.
                  </>,
                ],
                ["Launchpad curve sample", "1 in 10 bonding-curve launches (Pump.fun, LetsBonk, Meteora DBC and others), picked by a hash of the address so the sample does not depend on timing."],
                ["Migrated", "The destination pool of a sampled curve that graduated."],
              ]}
            />
            <p>
              Every collection run stores how many candidates were rejected and why. Pools later identified as self-priced stay in the database with
              the reason and are excluded from every statistic. Results describe pools that opened with real money; they say nothing about the
              thousands of tiny pools created each day.
            </p>
          </Section>

          <Section id="cadence" title="How often pools are read">
            <T
              head={["Tier", "Applies to", "Interval"]}
              rows={[
                ["Young", "Pools under 48 hours old", "1 hour"],
                ["Mature", "Everything else", "3 hours"],
                ["Cold", "Quote side under $250, or a graduated curve", "12 hours"],
              ]}
            />
            <p>After 7 days only the first reading of each UTC day is kept. Scheduled runs can start a few minutes late, so every comparison uses a tolerance window.</p>
          </Section>

          <Section id="indicators" title="Indicators">
            <T
              head={["Indicator", "Formula", "Not computed when"]}
              rows={[
                ["Liquidity change (window W)", "(Lₜ − Lₜ₋W) ÷ Lₜ₋W × 100", "base is 0; no reading within 10% of W from t − W; latest reading older than 4 h"],
                ["Liquidity retention", "Lₜ ÷ L at first observation × 100", "initial value missing or 0"],
                ["Liquidity decay (7 days)", "least-squares slope b of ln(L) on time in days, reported as (eᵇ − 1) × 100 % per day, with r² and point count", "fewer than 3 readings with L > 0, or readings spanning under 25% of the window"],
                ["Volume / liquidity", "24h volume ÷ quote-side USD", "quote side under $250 (a drained pool would divide by cents) or missing"],
                ["Age", "now − pool_created_at", "creation date missing or in the future"],
              ]}
            />
            <p>L is the quote-side balance in units unless stated. Every percentage shown carries its comparison window.</p>
          </Section>

          <Section id="states" title="States and survival">
            <T
              head={["State", "Rule (checked in this order)"]}
              rows={[
                ["Migrated", "Launchpad curve completed before the moment checked"],
                ["Unavailable", "Missing from 3 consecutive batch reads and confirmed with a 404 from the single-pool endpoint"],
                ["Unknown", "No reading within the tolerance, or a reading without composition or trade counts"],
                ["Drained", "Quote side under $250, or under 5% of the initial quote balance"],
                ["Dormant", "Liquidity present, zero trades in 24 h"],
                ["Active", "Liquidity present, at least one trade in 24 h"],
              ]}
            />
            <p>
              A horizon h is measured at <C>pool_created_at + h</C> using the closest reading within 10% of h (24 h ± 2.4 h, 7 d ± 16.8 h, 30 d ± 3 d).
              If that moment is still in the future the pool is <em>not reached</em>, not dead.
            </p>
            <p>
              <strong className="text-ink">Survival(h) = Active ÷ (cohort − Unknown − Not reached − Migrated)</strong>, shown with a 95% Wilson
              interval and the counts behind it. Migrated pools leave the denominator because their liquidity moved rather than vanished. Cohorts only
              include pools first observed within 6 hours of creation.
            </p>
          </Section>

          <Section id="pulls" title="Liquidity pulls">
            <p>
              When a pool&apos;s quote side falls by half between two readings (from at least $1k), or becomes residual, PoolScope reads its{" "}
              <C>liquidity_events</C>. Every drained pool is then labeled:
            </p>
            <T
              head={["Cause", "Rule"]}
              rows={[
                ["LP removal", "remove events add up to at least 50% of the pool's initial quote balance"],
                ["Sell-off", "events were checked after the drop and show no withdrawal of that size"],
                ["Undetermined", "the DEX has no events in the API, or they have not been checked yet"],
              ]}
            />
            <p>
              The time to a pull is estimated with <strong className="text-ink">Kaplan–Meier with delayed entry</strong>. A pool enters the risk set
              only from its first observation (it could not have been seen pulled before that), its event is the first remove after that point, and
              pools not pulled yet are censored at their latest reading. This lets pools of every age share one curve without counting young pools as
              survivors. Intervals use Greenwood&apos;s variance on the log-log scale.
            </p>
          </Section>

          <Section id="developers" title="Developer history">
            <p>
              For every tracked pool PoolScope reads the token&apos;s <C>developer_address</C> from the CoinGecko token info endpoint, and records
              which wallet sent the first remove event of each pulled pool. On December 2 the two matched in 755 of the 758 pulls where both were
              known.
            </p>
            <p>
              A pool&apos;s <strong className="text-ink">developer history</strong> counts the other tracked pools of the same developer that were
              pulled <em>before this pool was created</em>. Nothing after the launch is used, so the split is available the moment the pool appears.
              The Serial Pullers page compares the two groups with Kaplan–Meier curves (delayed entry, as above); pools whose developer the API does
              not report are left out of both groups.
            </p>
            <p>
              A developer&apos;s history only covers pools PoolScope tracks, which opened with at least $12.5k of real liquidity. A wallet with no pull
              on record may still have pulled from smaller pools. A listed wallet has pulled liquidity; that is a record of what happened on-chain,
              not a claim about intent.
            </p>
            <p>
              <strong className="text-ink">Live Warnings</strong> lists active pools whose developer has an earlier pull on record.{" "}
              <strong className="text-ink">Check a Wallet</strong> reads a wallet&apos;s Solana tokens from <C>/onchain/wallets/&#123;address&#125;/balances</C>{" "}
              and applies the same history to each token. Connecting a wallet only shares its public address; balances are cached for five
              minutes and the address is not stored.
            </p>
          </Section>

          <Section id="backfill" title="Why there is no backfill">
            <p>
              It would be convenient to build October and November cohorts from the API. We measured why that would mislead: for a 2-hour creation
              window, the megafilter lists 274 PumpSwap pools when the window is 6 hours old and 10 when it is 30 days old, and the median reserve rises
              from $0 to $1,647. Dead pools stop being listed, so a cohort rebuilt later shows mostly survivors.
            </p>
            <p>
              Liquidity events cannot rebuild the past either: they record provider adds and removes, but not the opening deposit or the trades that
              also move the balance. Every survival rate on PoolScope therefore comes from pools recorded when they appeared, starting December 1, 2026.
            </p>
          </Section>

          <Section id="labels" title="Pool Health Analysis">
            <T
              head={["Finding", "Criterion"]}
              rows={[
                ["Stable liquidity", "|24h change| ≤ 10%"],
                ["Growing liquidity", "24h change > +10%"],
                ["Declining liquidity", "24h change < −10%"],
                ["High liquidity decay", "7-day decay ≤ −20% per day with r² ≥ 0.5"],
                ["High activity", "24h volume ≥ 2× the quote side"],
                ["Low activity", "fewer than 10 trades in 24 h"],
                ["Insufficient data", "neither a 24h change nor a 7-day trend can be computed"],
              ]}
            />
            <p>There is no composite score. No finding states that a pool is safe or that a token is legitimate.</p>
          </Section>

          <Section id="api" title="How the CoinGecko API is used">
            <T
              head={["Endpoint", "Used for"]}
              rows={[
                [<C key="a">/onchain/pools/megafilter</C>, "Discovering new pools by DEX and creation time; launchpad curve sampling"],
                [<C key="b">/onchain/networks/solana/pools/multi/…</C>, "Batch readings, 50 pools per call, with include_composition"],
                [<C key="c">/onchain/networks/solana/pools/…</C>, "Confirming a pool is gone (404) before calling it unavailable"],
                [<C key="d">/onchain/networks/solana/pools/…/liquidity_events</C>, "Explaining drains: provider withdrawal or sell-off, and who pulled"],
                [<C key="e">/onchain/networks/solana/tokens/…/info</C>, "Token developer, holders and authorities: the early warning"],
              ]}
            />
            <p>
              Every request goes through one server-side client with a 400 requests/minute ceiling, retries only on 429/5xx with backoff, caching and
              request de-duplication. Each call is logged so usage can be audited. The API key never reaches the browser.
            </p>
          </Section>

          <Section id="limits" title="Known limitations">
            <ul className="list-disc space-y-2 pl-5">
              <li>30-day survival for the first cohort exists only from December 31, 2026.</li>
              <li>The entry floor selects pools that opened with real money; conclusions do not extend to smaller pools.</li>
              <li>Readings are hourly at best; a pool can be drained and refilled between two readings.</li>
              <li>Liquidity events are not available for every DEX; there the cause of a drain is left undetermined.</li>
              <li>Quote-side value depends on the quote asset&apos;s USD price; unit balances are used wherever a trend is measured.</li>
            </ul>
          </Section>
        </article>
      </div>
    </div>
  );
}
