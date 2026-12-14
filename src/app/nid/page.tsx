import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "NID resolver | Nahda Publications",
  description:
    "Resolve a Nahda Identifier (NID) to the published PDF, e.g. /nid/njst.2026.0007",
};

export default function NidResolverIndexPage() {
  return (
    <div className="page-wrap max-w-xl">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
        Nahda Identifier (NID)
      </p>
      <h1 className="page-title mt-1">Resolver</h1>
      <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
        Open a published paper by appending its serial to{" "}
        <code className="rounded bg-[var(--surface)] px-1.5 py-0.5 font-mono text-xs">
          /nid/
        </code>
        . Example:
      </p>
      <p className="mt-4 break-all rounded-xl border border-[var(--line)] bg-white px-4 py-3 font-mono text-sm text-[var(--accent)]">
        /nid/njst.2026.0007
      </p>
      <p className="mt-4 text-sm text-[var(--muted)]">
        That URL shows the bound PDF inline and keeps the NID in the address bar.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/nid/njst.2026.0007" className="btn-primary">
          Try example NID
        </Link>
        <Link href="/search" className="btn-secondary">
          Search catalogue
        </Link>
      </div>
    </div>
  );
}