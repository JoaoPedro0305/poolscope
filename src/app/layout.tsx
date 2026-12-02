import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Link from "next/link";
import { NavLinks } from "@/components/nav-links";
import "./globals.css";

const plexSans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://poolscope-eosin.vercel.app"),
  title: { default: "PoolScope", template: "%s · PoolScope" },
  description:
    "Liquidity survival and decay for new Solana pools, measured from first observation with verifiable (quote-side) liquidity. Data: CoinGecko API.",
};

function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-ink">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9 1.75V5M9 13v3.25M1.75 9H5M13 9h3.25" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="9" cy="9" r="1.6" fill="var(--accent)" />
      </svg>
      <span className="font-mono text-[15px] font-medium tracking-tight">PoolScope</span>
    </Link>
  );
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${plexSans.variable} ${plexMono.variable}`}>
      <body className="min-h-dvh antialiased">
        <div className="lg:grid lg:grid-cols-[224px_1fr]">
          <aside className="sticky top-0 z-20 border-b border-line bg-page/95 backdrop-blur lg:h-dvh lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between px-4 py-3 lg:block lg:px-5 lg:py-5">
              <Wordmark />
              <p className="hidden pt-1.5 text-xs leading-snug text-muted lg:block">Liquidity survival on Solana</p>
            </div>
            <NavLinks />
            <div className="absolute bottom-0 hidden w-full border-t border-line px-5 py-4 text-xs leading-relaxed text-muted lg:block">
              Data from{" "}
              <a href="https://www.coingecko.com/en/api" className="text-ink-2 underline hover:text-ink" target="_blank" rel="noreferrer">
                CoinGecko API
              </a>{" "}
              on-chain endpoints.
            </div>
          </aside>
          <main className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
            <div className="mx-auto max-w-[1240px]">{children}</div>
            <footer className="mx-auto mt-16 max-w-[1240px] border-t border-line pt-5 pb-8 text-xs text-muted">
              Pool data provided by{" "}
              <a href="https://www.coingecko.com/en/api" className="underline hover:text-ink-2" target="_blank" rel="noreferrer">
                CoinGecko
              </a>{" "}
              (GeckoTerminal on-chain API). PoolScope reports measurements, not investment advice; no indicator here says a pool is
              safe or a token is legitimate.
            </footer>
          </main>
        </div>
      </body>
    </html>
  );
}
