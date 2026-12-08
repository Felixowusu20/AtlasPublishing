"use client";

import { useRef, useState, type DragEvent } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { ManuscriptFigure } from "@/components/manuscript-editor";
import { shrinkDocxFileForUpload } from "@/lib/docx-shrink";

type ImportResult = {
  body: string;
  figures: ManuscriptFigure[];
  trimmedFrontMatter?: boolean;
  warnings?: string[];
  sourceName?: string;
};

type Props = {
  onImported: (result: ImportResult) => void;
  onError?: (message: string) => void;
  hasExistingBody?: boolean;
};

async function readImportError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const data = JSON.parse(text) as { error?: string };
    if (data.error?.trim()) return data.error.trim();
  } catch {
    /* not JSON */
  }
  if (res.status === 401) return "Sign in to Nahda Admin and try again.";
  if (res.status === 413) {
    return "That file is too large for the server. In Word, compress pictures, or save as .docx again and re-upload.";
  }
  if (res.status >= 500) {
    return "Import failed on the server. Wait a moment and try again, or upload a smaller .docx.";
  }
  if (text.trim()) return text.trim().slice(0, 280);
  return `Import failed (HTTP ${res.status}).`;
}

export function ManuscriptImportPanel({
  onImported,
  onError,
  hasExistingBody,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [googleUrl, setGoogleUrl] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<ImportResult | null>(null);

  function applyImport(result: ImportResult) {
    onImported(result);
    setNote(
      result.trimmedFrontMatter
        ? "The body now starts at the introduction. Title, authors, abstract, and keywords are unchanged."
        : "Imported. Check that the body starts at the introduction. Title and abstract still come from the template.",
    );
    setGoogleUrl("");
    setPending(null);
  }

  async function importForm(form: FormData) {
    setBusy(true);
    setNote("");
    onError?.("");
    try {
      const res = await fetch("/api/admin/import-manuscript", {
        method: "POST",
        body: form,
        credentials: "include",
      });
      if (!res.ok) {
        throw new Error(await readImportError(res));
      }
      const data = (await res.json()) as Record<string, unknown>;
      const body = String(data.body ?? "").trim();
      if (!body) throw new Error("No body text was found in that document.");
      const warnings = Array.isArray(data.warnings)
        ? data.warnings.filter((w): w is string => typeof w === "string")
        : undefined;
      const result: ImportResult = {
        body,
        figures: [],
        trimmedFrontMatter: Boolean(data.trimmedFrontMatter),
        warnings: warnings?.length ? warnings : undefined,
        sourceName:
          typeof data.sourceName === "string" ? data.sourceName : undefined,
      };
      if (hasExistingBody) {
        setPending(result);
        return;
      }
      applyImport(result);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | null) {
    if (!file) return;
    let upload = file;
    try {
      upload = await shrinkDocxFileForUpload(file);
    } catch {
      upload = file;
    }
    const form = new FormData();
    form.set("file", upload);
    await importForm(form);
  }

  async function onGoogle() {
    const url = googleUrl.trim();
    if (!url) {
      onError?.("Paste a Google Docs link first.");
      return;
    }
    const form = new FormData();
    form.set("googleUrl", url);
    await importForm(form);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void onFile(file);
  }

  return (
    <div
      className={`rounded-xl border border-dashed p-4 ${
        dragOver
          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
          : "border-[var(--line)] bg-[var(--surface)]/50"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <p className="text-xs font-semibold text-[var(--ink)]">
        Introduction to References
      </p>
      <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
        The journal template already holds the title, authors, ORCID, affiliations,
        abstract, and keywords for this journal.         Import a Word or Google Doc for the text, tables, and figure
        captions. Images stay as placeholders — click each figure in the
        editor to upload the picture (no duplicate auto-import).
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = "";
            void onFile(file);
          }}
        />
        <button
          type="button"
          className="btn-primary !px-3 !py-2 text-xs"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? "Importing…" : "Upload Word .docx"}
        </button>
        <span className="text-[11px] text-[var(--muted)]">or drop a file here</span>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          value={googleUrl}
          onChange={(e) => setGoogleUrl(e.target.value)}
          placeholder="Paste a Google Docs link"
          className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-xs"
        />
        <button
          type="button"
          className="btn-secondary !px-3 !py-2 text-xs"
          disabled={busy}
          onClick={() => void onGoogle()}
        >
          Import Google Doc
        </button>
      </div>
      <p className="mt-1.5 text-[10px] text-[var(--muted)]">
        Google Docs: Share → Anyone with the link can view, or File → Download →
        Microsoft Word (.docx, up to 50 MB) and upload that file.
      </p>
      {note ? (
        <p className="mt-2 text-[11px] text-emerald-800">{note}</p>
      ) : null}
      <ConfirmDialog
        open={pending !== null}
        tone="accent"
        className="z-[260]"
        eyebrow="Import"
        title="Replace the paper body?"
        description={
          <>
            <p>
              This document will take the place of the current introduction
              through the references.
            </p>
            <ul className="mt-3 space-y-1.5 text-xs">
              <li className="flex gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                Title, authors, abstract, and keywords stay on the template
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                Only the paper body is replaced
              </li>
            </ul>
          </>
        }
        confirmLabel="Replace body"
        cancelLabel="Keep current text"
        onConfirm={() => {
          if (pending) applyImport(pending);
        }}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
