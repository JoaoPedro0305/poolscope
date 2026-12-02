"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/live", label: "Live Warnings" },
  { href: "/wallet", label: "Check a Wallet" },
  { href: "/pools", label: "Explore Pools" },
  { href: "/rankings", label: "Rankings" },
  { href: "/survival", label: "Survival Analysis" },
  { href: "/pullers", label: "Serial Pullers" },
  { href: "/compare", label: "Compare" },
  { href: "/docs", label: "Documentation" },
] as const;

export function NavLinks() {
  const path = usePathname();
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <nav aria-label="Main" className="overflow-x-auto px-2 pb-2 lg:overflow-visible lg:px-3 lg:pb-0">
      <ul className="flex gap-1 lg:flex-col lg:gap-0.5">
        {NAV.map((item) => {
          const active = isActive(item.href);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-md px-3 py-1.5 text-sm transition-colors ${
                  active ? "bg-surface-3 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
