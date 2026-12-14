import Link from "next/link";
import { nidPath } from "@/lib/doi";
import {
  articleDownloadPath,
  articleViewPath,
} from "@/lib/submission-utils";

type Props = {
  slug: string;
  title: string;
  journalTitle: string;
  nidDisplay: string;
  hasPdf: boolean;
  download?: boolean;
};

/**
 * Keeps the browser on `/nid/jcode.year.####` while showing the bound PDF inline.
 */
export function NidPdfResolver({
  slug,
  title,
  journalTitle,
  nidDisplay,
  hasPdf,
}: Props) {
  const pdfSrc = articleViewPath(slug);
  const downloadHref = hasPdf ? articleDownloadPath(slug) : null;
  const articleHref = `/articles/${slug}`;
  const recordHref = `${nidPath(nidDisplay)}?record=1`;

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--surface)]">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-white px-4 py-2.5 sm:px-5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--ink)]">
            {title}
          </p>
          <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
            {journalTitle}
            <span className="mx-1.5 text-[var(--line)]">·</span>
            <span className="font-mono text-[var(--accent)]">{nidDisplay}</span>
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <Link
            href={articleHref}
            className="rounded-lg px-2.5 py-1.5 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--accent)]"
          >
            Article page
          </Link>
          <Link
            href={recordHref}
            className="rounded-lg px-2.5 py-1.5 text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--accent)]"
          >
            Metadata
          </Link>
          {downloadHref ? (
            <a href={downloadHref} className="btn-secondary py-1.5 text-xs">
              Download
            </a>
          ) : null}
        </nav>
      </header>

      {hasPdf ? (
        <iframe
          src={pdfSrc}
          title={title}
          className="min-h-0 w-full flex-1 border-0 bg-neutral-200"
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="max-w-md text-sm text-[var(--muted)]">
            This NID is registered, but the public PDF is not available yet.
          </p>
          <Link href={articleHref} className="btn-primary">
            View article page
          </Link>
        </div>
      )}
    </div>
  );
}