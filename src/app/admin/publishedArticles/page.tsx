"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { NahdaArticleTemplate } from "@/components/atlas-article-template";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { type ManuscriptFigure } from "@/components/manuscript-editor";
import { ManuscriptImportPanel } from "@/components/manuscript-import";
import { NahdaLoader } from "@/components/nahda-loader";
import { AuthorOrcidLine, OrcidIdIcon } from "@/components/orcid-id";
import { useAutosave } from "@/hooks/use-autosave";
import { uploadFileDirect } from "@/lib/client-upload";
import {
  articleTemplateToPdf,
  beginArticlePrint,
  endArticlePrint,
  nahdaPdfFile,
  pdfErrorMessage,
  stripChromePrintHeader,
} from "@/lib/nahda-pdf";
import {
  formatAuthorWithOrcid,
  normalizeOrcid,
  parseAuthorOrcid,
} from "@/lib/orcid";
import { nidPath } from "@/lib/doi";
import { htmlToPlainText } from "@/lib/import-manuscript";
import { slugify } from "@/lib/submission-utils";
import {
  parseSupplementaryFiles,
  supplementaryPath,
  type SupplementaryFile,
} from "@/lib/supplementary-files";
import { RichTextField } from "@/components/rich-text-field";
import { TemplateFormatToolbar } from "@/components/template-format-toolbar";
import { journalArticlePalette } from "@/lib/journal-colors";
import { formatArticleDate, toDateInputValue } from "@/lib/article-dates";
import {
  findIssueRecord,
  issuesForJournal,
  numberedIssuePlacement,
  type IssueRecord,
} from "@/lib/issues";

type AuthorEntry = {
  name: string;
  orcid: string;
};

type QueueItem = {
  id: string;
  manuscriptId: string;
  title: string;
  abstract: string;
  keywords: string[];
  articleType: string;
  status: string;
  progress: number;
  authorsJson?: {
    name?: string;
    affiliation?: string;
    orcid?: string | null;
  }[] | null;
  submittedAt: string;
  manuscriptUrl?: string | null;
  productionBody?: string | null;
  productionFigures?: ManuscriptFigure[] | null;
  supplementaryFiles?: SupplementaryFile[] | null;
  manuscriptReadyAt?: string | null;
  funding?: string | null;
  conflictOfInterest?: string | null;
  journal: {
    id: string;
    title: string;
    shortTitle: string;
    slug: string;
    coverColor: string;
    coverImageUrl?: string | null;
    issn?: string | null;
    frequency?: string | null;
    foundedYear?: number | null;
  };
  author: {
    id: string;
    name: string;
    email: string;
    institution?: string | null;
    orcid?: string | null;
  };
};

type PublishedItem = {
  id: string;
  slug: string;
  title: string;
  publishedAt: string;
  journal: {
    title: string;
    shortTitle?: string;
    slug?: string;
    coverColor?: string | null;
  };
  submission?: {
    id: string;
    manuscriptId: string;
    author: { name: string; email: string };
  } | null;
};

type TemplateForm = {
  title: string;
  authorEntries: AuthorEntry[];
  affiliations: string;
  abstract: string;
  keywords: string;
  articleType: string;
  doi: string;
  issn: string;
  volume: string;
  issue: string;
  pages: string;
  receivedAt: string;
  acceptedAt: string;
  publishedAt: string;
  license: string;
  openAccess: boolean;
  isFeatured: boolean;
  logoUrl: string;
  body: string;
  figures: ManuscriptFigure[];
  pdfUrl: string;
  supplementary: SupplementaryFile[];
};

function authorEntriesFromSubmission(sub: QueueItem): AuthorEntry[] {
  if (Array.isArray(sub.authorsJson) && sub.authorsJson.length > 0) {
    const rows = sub.authorsJson
      .map((a, i) => {
        const parsed = parseAuthorOrcid(a.name ?? "");
        if (!parsed.name) return null;
        const orcid =
          normalizeOrcid(a.orcid) ||
          parsed.orcid ||
          (i === 0 ? normalizeOrcid(sub.author.orcid) : null);
        return { name: parsed.name, orcid: orcid ?? "" };
      })
      .filter((row): row is AuthorEntry => Boolean(row));
    if (rows.length) return rows;
  }
  const parsed = parseAuthorOrcid(sub.author.name);
  return [
    {
      name: parsed.name || sub.author.name,
      orcid: normalizeOrcid(sub.author.orcid) ?? parsed.orcid ?? "",
    },
  ];
}

function boundAuthorNames(entries: AuthorEntry[]): string[] {
  return entries
    .map((row) => formatAuthorWithOrcid(row.name, row.orcid))
    .filter(Boolean);
}

function affiliationsFromSubmission(sub: QueueItem): string {
  if (Array.isArray(sub.authorsJson) && sub.authorsJson.length > 0) {
    const list = sub.authorsJson
      .map((a) => a.affiliation)
      .filter(Boolean) as string[];
    if (list.length) return list.join("\n");
  }
  return sub.author.institution ?? "";
}

function emptyForm(): TemplateForm {
  return {
    title: "",
    authorEntries: [{ name: "", orcid: "" }],
    affiliations: "",
    abstract: "",
    keywords: "",
    articleType: "Research Article",
    doi: "",
    issn: "",
    volume: "",
    issue: "",
    pages: "",
    receivedAt: "",
    acceptedAt: "",
    publishedAt: "",
    license: "CC BY 4.0",
    openAccess: true,
    isFeatured: true,
    logoUrl: "",
    body: "",
    figures: [],
    pdfUrl: "",
    supplementary: [],
  };
}

function parseFigures(value: unknown): ManuscriptFigure[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (f): f is ManuscriptFigure =>
      !!f &&
      typeof f === "object" &&
      typeof (f as ManuscriptFigure).id === "string" &&
      typeof (f as ManuscriptFigure).url === "string" &&
      typeof (f as ManuscriptFigure).filename === "string",
  );
}

function splitList(value: string, sep: "," | "\n") {
  return value
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function PublishedArticlesPage() {
  const router = useRouter();
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [recent, setRecent] = useState<PublishedItem[]>([]);
  const [journalIssues, setJournalIssues] = useState<IssueRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<TemplateForm>(emptyForm());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadingSupplementary, setUploadingSupplementary] = useState(false);
  const [pdfKind, setPdfKind] = useState<"none" | "uploaded" | "generated">(
    "none",
  );
  const [uploadedPdfName, setUploadedPdfName] = useState("");
  const [publishPhase, setPublishPhase] = useState<
    "idle" | "pdf" | "upload" | "publish"
  >("idle");
  const [publishMode, setPublishMode] = useState<
    "uploaded" | "generated" | null
  >(null);
  const pdfSourceRef = useRef<HTMLDivElement>(null);
  const cleanedPdfInputRef = useRef<HTMLInputElement>(null);
  const templateScopeRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [draftDirty, setDraftDirty] = useState(false);
  const [autosaveNote, setAutosaveNote] = useState("");
  const [pending, setPending] = useState<{
    id: string;
    title: string;
    manuscriptId?: string;
    forEdit: boolean;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const selected = useMemo(
    () => queue.find((q) => q.id === selectedId) ?? null,
    [queue, selectedId],
  );

  const previewAuthors = useMemo(
    () => boundAuthorNames(form.authorEntries),
    [form.authorEntries],
  );
  const previewAffiliations = useMemo(
    () => splitList(form.affiliations, "\n"),
    [form.affiliations],
  );
  const previewKeywords = useMemo(
    () => splitList(form.keywords, ","),
    [form.keywords],
  );
  const previewDates = useMemo(
    () => ({
      receivedAt: formatArticleDate(form.receivedAt) || undefined,
      acceptedAt: formatArticleDate(form.acceptedAt) || undefined,
      publishedAt: formatArticleDate(form.publishedAt) || undefined,
    }),
    [form.receivedAt, form.acceptedAt, form.publishedAt],
  );
  const selectedJournalIssues = useMemo(
    () =>
      selected ? issuesForJournal(journalIssues, selected.journal.id) : [],
    [journalIssues, selected],
  );
  const matchedIssue = useMemo(
    () =>
      selected
        ? findIssueRecord(
            journalIssues,
            selected.journal.id,
            form.volume,
            form.issue,
          )
        : null,
    [journalIssues, selected, form.volume, form.issue],
  );
  const suggestedPlacement = useMemo(() => {
    if (!selected) return null;
    return numberedIssuePlacement({
      publishedAt: form.publishedAt || new Date(),
      frequency: selected.journal.frequency,
      foundedYear: selected.journal.foundedYear,
    });
  }, [
    selected,
    form.publishedAt,
  ]);

  const skipDirty = useRef(false);
  const formRef = useRef(form);
  const selectedIdRef = useRef(selectedId);
  useEffect(() => {
    formRef.current = form;
    selectedIdRef.current = selectedId;
  });

  const persistDraft = useCallback(async () => {
    const id = selectedIdRef.current;
    const f = formRef.current;
    if (!id) return;
    setAutosaveNote("Saving…");
    const payload: Record<string, unknown> = {
      submissionId: id,
      body: f.body,
      figures: f.figures,
      done: false,
      keywords: splitList(f.keywords, ","),
      supplementaryFiles: f.supplementary,
    };
    if (f.title.trim().length >= 2) payload.title = f.title.trim();
    if (htmlToPlainText(f.abstract).trim().length >= 10) {
      payload.abstract = f.abstract.trim();
    }
    try {
      const res = await fetch("/api/admin/manuscripts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed");
      if (selectedIdRef.current !== id) return;
      setDraftDirty(false);
      setAutosaveNote("Saved");
      setQueue((prev) =>
        prev.map((q) =>
          q.id === id
            ? {
                ...q,
                title: data.submission?.title ?? f.title.trim(),
                abstract: data.submission?.abstract ?? f.abstract.trim(),
                keywords: data.submission?.keywords ?? q.keywords,
                productionBody: f.body,
                productionFigures: f.figures,
                supplementaryFiles: f.supplementary,
              }
            : q,
        ),
      );
    } catch {
      setAutosaveNote("Couldn’t autosave");
    }
  }, []);

  useAutosave({
    enabled: Boolean(selectedId),
    dirty: draftDirty,
    delayMs: 1200,
    save: persistDraft,
  });

  useEffect(() => {
    if (!selectedId) return;
    if (skipDirty.current) {
      skipDirty.current = false;
      return;
    }
    setDraftDirty(true);
  }, [form, selectedId]);

  function selectSubmission(sub: QueueItem) {
    if (draftDirty && selectedIdRef.current && selectedIdRef.current !== sub.id) {
      void persistDraft();
    }
    skipDirty.current = true;
    setDraftDirty(false);
    setAutosaveNote("");
    setSelectedId(sub.id);
    setError("");
    setSuccess("");
    setDetailsOpen(false);
    const figures = parseFigures(sub.productionFigures);
    const savedBody = sub.productionBody?.trim()
      ? sub.productionBody
      : emptyForm().body;
    // Title, abstract, keywords always come from the accepted submission
    const publishedAt = toDateInputValue(new Date());
    const placement = numberedIssuePlacement({
      publishedAt,
      frequency: sub.journal.frequency,
      foundedYear: sub.journal.foundedYear,
    });
    setForm({
      title: sub.title?.trim() || "",
      authorEntries: authorEntriesFromSubmission(sub),
      affiliations: affiliationsFromSubmission(sub),
      abstract: sub.abstract?.trim() || "",
      keywords: (sub.keywords ?? []).join(", "),
      articleType: sub.articleType || "Research Article",
      doi: "",
      issn: sub.journal.issn ?? "",
      volume: placement.volume,
      issue: placement.issue,
      pages: "",
      receivedAt: toDateInputValue(sub.submittedAt),
      acceptedAt: "",
      publishedAt,
      license: "CC BY 4.0",
      openAccess: true,
      isFeatured: true,
      logoUrl: sub.journal.coverImageUrl || "",
      body: savedBody,
      figures,
      pdfUrl: "",
      supplementary: parseSupplementaryFiles(sub.supplementaryFiles),
    });
    setPdfKind("none");
    setUploadedPdfName("");

    void fetch(
      `/api/admin/publish-queue/doi?journalId=${encodeURIComponent(sub.journal.id)}`,
      { cache: "no-store" },
    )
      .then((res) => res.json())
      .then((data) => {
        if (data.doi) {
          setForm((f) => ({ ...f, doi: data.doi as string }));
        }
      })
      .catch(() => undefined);
  }

  function updateAuthorEntry(
    index: number,
    key: keyof AuthorEntry,
    value: string,
  ) {
    setForm((f) => ({
      ...f,
      authorEntries: f.authorEntries.map((row, i) =>
        i === index ? { ...row, [key]: value } : row,
      ),
    }));
  }

  function addAuthorEntry() {
    setForm((f) => ({
      ...f,
      authorEntries: [...f.authorEntries, { name: "", orcid: "" }],
    }));
  }

  function removeAuthorEntry(index: number) {
    setForm((f) => {
      const next = f.authorEntries.filter((_, i) => i !== index);
      return {
        ...f,
        authorEntries: next.length ? next : [{ name: "", orcid: "" }],
      };
    });
  }

  async function load(preferId?: string | null) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/publish-queue", {
        cache: "no-store",
      });
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        setError(
          "Publish queue API did not return JSON. Restart the Next.js server and try again.",
        );
        setQueue([]);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load publish queue");
        setQueue([]);
        return;
      }
      const nextQueue: QueueItem[] = data.queue ?? [];
      setQueue(nextQueue);
      setRecent(data.recentlyPublished ?? []);
      setJournalIssues(data.journalIssues ?? []);

      const targetId =
        preferId ||
        (typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("id")
          : null);
      if (targetId) {
        const match = nextQueue.find((q) => q.id === targetId);
        if (match) selectSubmission(match);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load queue");
      setQueue([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Initial queue load for the publish workspace
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only
  }, []);

  async function onLogoUpload(file: File | null) {
    if (!file) return;
    setUploadingLogo(true);
    setError("");
    try {
      const data = await uploadFileDirect(file, {
        folder: "nahda/branding",
        resourceType: "image",
      });
      setForm((f) => ({ ...f, logoUrl: data.url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logo upload failed");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function onPdfUpload(file: File | null) {
    if (!file) return;
    if (file.type && file.type !== "application/pdf") {
      setError(
        "Upload the cleaned Print PDF only — Word and Google Docs files stay in editing, not in the public download.",
      );
      return;
    }
    setUploadingPdf(true);
    setError("");
    setSuccess("");
    try {
      const cleaned = await stripChromePrintHeader(file);
      const data = await uploadFileDirect(cleaned, {
        folder: "atlas/published-pdfs",
        resourceType: "raw",
      });
      setForm((f) => ({ ...f, pdfUrl: data.url }));
      setPdfKind("uploaded");
      setUploadedPdfName(file.name);
      setSuccess(
        "Cleaned Print PDF uploaded (browser date header removed). Publish uploaded PDF to bind it to the article page and author email.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF upload failed");
    } finally {
      setUploadingPdf(false);
      if (cleanedPdfInputRef.current) cleanedPdfInputRef.current.value = "";
    }
  }

  async function onSupplementaryUpload(files: FileList | null) {
    if (!files?.length || !selected) return;
    setUploadingSupplementary(true);
    setError("");
    try {
      const uploaded: SupplementaryFile[] = [];
      for (const file of Array.from(files)) {
        const data = await uploadFileDirect(file, {
          folder: `nahda/supplementary/${selected.id}`,
          resourceType: file.type.startsWith("image/") ? "image" : "raw",
          prepare: false,
        });
        const label = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
        uploaded.push({
          id: crypto.randomUUID(),
          label: label || file.name,
          fileName: file.name,
          url: data.url,
        });
      }
      setForm((f) => ({
        ...f,
        supplementary: [...f.supplementary, ...uploaded],
      }));
      setSuccess(
        uploaded.length === 1
          ? "Supplementary file attached to this paper."
          : `${uploaded.length} supplementary files attached to this paper.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Supplementary upload failed");
    } finally {
      setUploadingSupplementary(false);
    }
  }

  async function onUploadAndPublish(file: File | null) {
    if (!file) return;
    if (file.type && file.type !== "application/pdf") {
      setError(
        "Upload the cleaned Print PDF only — Word and Google Docs files stay in editing, not in the public download.",
      );
      return;
    }
    setUploadingPdf(true);
    setError("");
    setSuccess("");
    try {
      const cleaned = await stripChromePrintHeader(file);
      const data = await uploadFileDirect(cleaned, {
        folder: "atlas/published-pdfs",
        resourceType: "raw",
      });
      setForm((f) => ({ ...f, pdfUrl: data.url }));
      setPdfKind("uploaded");
      setUploadedPdfName(file.name);
      setUploadingPdf(false);
      await onPublish("uploaded", data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF upload failed");
      setUploadingPdf(false);
    } finally {
      if (cleanedPdfInputRef.current) cleanedPdfInputRef.current.value = "";
    }
  }

  async function generateAndUploadPdf() {
    try {
      const root = pdfSourceRef.current;
      if (!root) {
        throw new Error(
          "The Nahda template is still loading. Wait a moment and try again.",
        );
      }
      const blob = await articleTemplateToPdf(root);
      const file = nahdaPdfFile(form.title || selected?.title || "article", blob);
      return await uploadFileDirect(file, {
        folder: "atlas/published-pdfs",
        resourceType: "raw",
      });
    } catch (err) {
      console.error("[nahda-pdf]", err);
      throw new Error(
        pdfErrorMessage(
          err,
          "Could not generate the Nahda-styled PDF. Stay on this page and try Publish again.",
        ),
      );
    }
  }

  async function onGeneratePdf() {
    setUploadingPdf(true);
    setError("");
    setSuccess("");
    try {
      if (draftDirty) await persistDraft();
      await new Promise((resolve) => window.setTimeout(resolve, 120));
      const uploaded = await generateAndUploadPdf();
      setForm((f) => ({ ...f, pdfUrl: uploaded.url }));
      setPdfKind("generated");
      setUploadedPdfName("");
      setSuccess(
        "Nahda-styled PDF generated from the template. Open it to proof, then use Generate PDF & publish.",
      );
    } catch (err) {
      setError(
        pdfErrorMessage(err, "Could not generate the Nahda PDF from the template."),
      );
    } finally {
      setUploadingPdf(false);
    }
  }

  function printPreview() {
    setDetailsOpen(false);
    beginArticlePrint(form.title || selected?.title || "Article");
    const restore = () => {
      endArticlePrint();
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.setTimeout(() => window.print(), 450);
  }

  const closeWorkspace = useCallback(async () => {
    if (publishing || uploadingPdf) return;
    if (draftDirty) await persistDraft();
    setSelectedId(null);
    setForm(emptyForm());
    setDetailsOpen(false);
    setPdfKind("none");
    setUploadedPdfName("");
  }, [publishing, uploadingPdf, draftDirty, persistDraft]);

  useEffect(() => {
    if (!selected) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (detailsOpen) {
        setDetailsOpen(false);
        return;
      }
      void closeWorkspace();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [selected, detailsOpen, closeWorkspace]);

  async function onPublish(
    mode: "uploaded" | "generated",
    readyPdfUrl?: string,
  ) {
    if (!selected) return;
    if (draftDirty) await persistDraft();
    setPublishing(true);
    setPublishMode(mode);
    setPublishPhase(mode === "uploaded" ? "publish" : "pdf");
    setError("");
    setSuccess("");

    const authors = boundAuthorNames(form.authorEntries);
    const affiliations = splitList(form.affiliations, "\n");
    const keywords = splitList(form.keywords, ",");

    if (!authors.length) {
      setPublishing(false);
      setPublishPhase("idle");
      setPublishMode(null);
      setError("Add at least one author name.");
      return;
    }
    if (htmlToPlainText(form.abstract).trim().length < 10) {
      setPublishing(false);
      setPublishPhase("idle");
      setPublishMode(null);
      setError("Add an abstract before publishing.");
      return;
    }

    let pdfUrl = readyPdfUrl || form.pdfUrl;
    if (mode === "uploaded") {
      if (!pdfUrl) {
        setPublishing(false);
        setPublishPhase("idle");
        setPublishMode(null);
        setError(
          "Upload the cleaned Print PDF first, then click Publish uploaded PDF.",
        );
        return;
      }
    } else {
      try {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
        const uploaded = await generateAndUploadPdf();
        pdfUrl = uploaded.url;
        setForm((f) => ({ ...f, pdfUrl }));
        setPdfKind("generated");
        setPublishPhase("upload");
      } catch (err) {
        setPublishing(false);
        setPublishPhase("idle");
        setPublishMode(null);
        setError(
          pdfErrorMessage(
            err,
            "Could not generate the Nahda-styled PDF. Stay on this page and try Publish again.",
          ),
        );
        return;
      }
    }

    setPublishPhase("publish");
    const res = await fetch("/api/admin/publish-queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submissionId: selected.id,
        title: form.title,
        authors,
        affiliations,
        abstract: form.abstract,
        keywords,
        articleType: form.articleType,
        doi: form.doi || undefined,
        issn: form.issn || undefined,
        volume: form.volume || undefined,
        issue: form.issue || undefined,
        pages: form.pages || undefined,
        receivedAt: form.receivedAt || undefined,
        acceptedAt: form.acceptedAt || undefined,
        publishedAt: form.publishedAt || undefined,
        license: form.license || undefined,
        openAccess: form.openAccess,
        isFeatured: form.isFeatured,
        coverImageUrl:
          form.logoUrl || selected.journal.coverImageUrl || undefined,
        body: form.body || undefined,
        figures: form.figures.map((f) => ({
          url: f.url,
          filename: f.filename,
          caption: f.caption,
        })),
        pdfUrl,
        supplementaryFiles: form.supplementary,
      }),
    });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      setPublishing(false);
      setPublishPhase("idle");
      setPublishMode(null);
      setError("Publish failed: server returned an unexpected response.");
      return;
    }
    const data = await res.json();
    setPublishing(false);
    setPublishPhase("idle");
    setPublishMode(null);

    if (!res.ok) {
      setError(data.error ?? "Publish failed");
      return;
    }

    setSuccess(
      data.emailSent
        ? `Published${data.doi ? ` with NID ${data.doi}` : ""}. The ${mode === "uploaded" ? "uploaded Print PDF" : "generated Nahda PDF"} is bound to the article page. Congratulations email sent to ${selected.author.email}.`
        : `Published at ${data.articleUrl}${data.doi ? ` · NID ${data.doi}` : ""}. Email was not sent — check SMTP settings.`,
    );
    setSelectedId(null);
    setForm(emptyForm());
    setPdfKind("none");
    setUploadedPdfName("");
    await load();
  }

  function askDeleteArticle(article: PublishedItem, forEdit: boolean) {
    setPending({
      id: article.id,
      title: article.title,
      manuscriptId: article.submission?.manuscriptId,
      forEdit,
    });
  }

  async function confirmDeleteArticle() {
    if (!pending) return;
    const { id: articleId, forEdit } = pending;
    setError("");
    setSuccess("");
    setActionBusy(true);
    try {
      const res = forEdit
        ? await fetch("/api/admin/articles/unpublish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: articleId }),
          })
        : await fetch(
            `/api/admin/articles?id=${encodeURIComponent(articleId)}`,
            { method: "DELETE" },
          );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ??
            (forEdit ? "Could not unpublish article" : "Could not delete article"),
        );
      }
      setPending(null);
      if (forEdit && data.editUrl) {
        router.push(data.editUrl as string);
        return;
      }
      setSuccess(
        "Moved to recycle bin. It is no longer live or visible to the author as published.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setPending(null);
    } finally {
      setActionBusy(false);
    }
  }

  const uploadedPublishLabel =
    publishing && publishMode === "uploaded"
      ? "Publishing uploaded PDF…"
      : pdfKind === "uploaded" && form.pdfUrl
        ? "Publish uploaded PDF"
        : "Upload cleaned PDF & publish";
  const generatedPublishLabel =
    publishing && publishMode === "generated"
      ? publishPhase === "pdf" || publishPhase === "upload"
        ? "Generating Nahda PDF…"
        : "Publishing…"
      : "Generate PDF & publish";

  function renderArticleTemplate() {
    if (!selected) return null;
    return (
      <NahdaArticleTemplate
        journalTitle={selected.journal.title}
        journalShortTitle={selected.journal.shortTitle}
        journalSlug={selected.journal.slug}
        coverColor={selected.journal.coverColor}
        journalUrl={`/journals/${selected.journal.slug}`}
        articleUrl={`/articles/${slugify(form.title)}`}
        manuscriptId={selected.manuscriptId}
        title={form.title}
        authors={previewAuthors}
        affiliations={previewAffiliations}
        abstract={form.abstract}
        keywords={previewKeywords}
        articleType={form.articleType}
        doi={form.doi}
        volume={form.volume}
        issue={form.issue}
        pages={form.pages}
        receivedAt={previewDates.receivedAt}
        acceptedAt={previewDates.acceptedAt}
        publishedAt={previewDates.publishedAt}
        license={form.license}
        openAccess={form.openAccess}
        logoUrl={form.logoUrl || selected.journal.coverImageUrl || null}
        funding={selected.funding}
        conflictOfInterest={selected.conflictOfInterest}
        body={form.body}
        supplementaryHref={
          form.supplementary.length
            ? supplementaryPath(slugify(form.title) || "article")
            : undefined
        }
      />
    );
  }

  return (
    <div>
      <ConfirmDialog
        open={Boolean(pending)}
        tone={pending?.forEdit ? "accent" : "danger"}
        eyebrow={pending?.manuscriptId ?? "Published article"}
        title={
          pending?.forEdit
            ? "Open in Full manuscripts?"
            : "Move to recycle bin?"
        }
        description={
          pending?.forEdit ? (
            <>
              <p>
                <span className="font-medium text-[var(--ink)]">
                  “{pending.title}”
                </span>{" "}
                will be unpublished so you can revise the full manuscript.
              </p>
              <ul className="mt-3 space-y-1.5 text-xs">
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                  Leaves the public site until you publish again
                </li>
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                  Author download is disabled until republished
                </li>
                <li className="flex gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--accent)]" />
                  Opens Full manuscripts with this paper selected
                </li>
              </ul>
            </>
          ) : (
            <>
              <p>
                Move{" "}
                <span className="font-medium text-[var(--ink)]">
                  “{pending?.title}”
                </span>{" "}
                to the recycle bin.
              </p>
              <p className="mt-2 text-xs">
                It leaves the public site and the author’s published list. You
                can restore it later from Recycle bin.
              </p>
            </>
          )
        }
        confirmLabel={
          pending?.forEdit ? "Unpublish & edit" : "Move to bin"
        }
        cancelLabel="Keep published"
        busy={actionBusy}
        onCancel={() => {
          if (!actionBusy) setPending(null);
        }}
        onConfirm={() => void confirmDeleteArticle()}
      />
      <style jsx global>{`
        @media print {
          html,
          body {
            display: block !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            background: white !important;
          }

          html.nahda-print-article .publish-workspace-overlay {
            position: static !important;
            inset: auto !important;
            height: auto !important;
            overflow: visible !important;
            background: white !important;
          }
          html.nahda-print-article .publish-workspace-chrome {
            display: none !important;
          }

          #nahda-article-template {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            height: auto !important;
            overflow: visible !important;
            box-shadow: none !important;
            outline: none !important;
            border: none !important;
            background: white !important;
          }
        }
      `}</style>

      <div className="print:hidden">
        <div className="relative overflow-hidden rounded-2xl border border-[var(--accent)]/15 bg-[linear-gradient(135deg,var(--accent-soft)_0%,#fff_55%,#fff8f4_100%)] px-5 py-6 sm:px-7 sm:py-7">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-[var(--accent)]/10 blur-2xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-12 left-1/3 h-28 w-28 rounded-full bg-[var(--brand-orange)]/10 blur-2xl"
          />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">
                Nahda editorial
              </p>
              <h1 className="mt-1.5 font-[family-name:var(--font-display)] text-2xl text-[var(--ink)] sm:text-3xl">
                Publish accepted papers
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                Click a paper to open the journal template editor. Import Word or
                Google Docs, edit in place, then publish. Nahda generates the
                styled PDF — readers never get the original Word file.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-secondary !px-3 !py-2 text-xs"
                onClick={() => void load()}
              >
                Refresh queue
              </button>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-orange)]" />
                {queue.length} ready
              </span>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 print:hidden">
          {error}
        </p>
      )}

      <div className="mt-8">
        <section>
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--line)] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">
                Accepted queue
              </h2>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Each card opens the journal template for that manuscript.
              </p>
            </div>
          </div>
          {loading && (
            <NahdaLoader variant="inline" label="Loading accepted queue…" />
          )}
          {!loading && queue.length === 0 && (
            <p className="mt-4 rounded-2xl border border-dashed border-[var(--accent)]/30 bg-[var(--accent-soft)]/50 px-5 py-8 text-center text-sm text-[var(--muted)]">
              No accepted papers waiting. Mark a submission as Accepted in the
              inbox first.
            </p>
          )}
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {queue.map((sub) => {
              const active = sub.id === selectedId;
              const spine = sub.journal.coverColor || "var(--accent)";
              const progress = Math.max(0, Math.min(100, sub.progress ?? 0));
              return (
                <li key={sub.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => selectSubmission(sub)}
                    className={`group flex h-full w-full overflow-hidden rounded-2xl text-left shadow-sm ring-1 transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                      active
                        ? "bg-[var(--accent-soft)] ring-[var(--accent)] ring-2"
                        : "bg-white ring-[var(--line)] hover:ring-[var(--accent)]/35"
                    }`}
                  >
                    <span
                      aria-hidden
                      className="w-1.5 shrink-0 self-stretch"
                      style={{ background: spine }}
                    />
                    <span className="flex min-w-0 flex-1 flex-col p-4">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                          {sub.manuscriptId}
                        </span>
                        <span className="rounded-md bg-[var(--surface)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          {sub.journal.shortTitle}
                        </span>
                        {active ? (
                          <span className="rounded-md bg-[var(--brand-orange)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                            Open
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-3 line-clamp-3 font-[family-name:var(--font-display)] text-[15px] font-semibold leading-snug text-[var(--ink)] transition group-hover:text-[var(--accent)]">
                        {sub.title}
                      </span>
                      <span className="mt-2 truncate text-xs text-[var(--muted)]">
                        {sub.author.name}
                      </span>
                      <span className="mt-4 block">
                        <span className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          <span>Production</span>
                          <span className="text-[var(--accent)]">{progress}%</span>
                        </span>
                        <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--accent-soft)]">
                          <span
                            className="block h-full rounded-full bg-[var(--accent)] transition-[width]"
                            style={{ width: `${progress}%` }}
                          />
                        </span>
                      </span>
                      <span className="mt-4 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)]">
                        Open editor
                        <span aria-hidden className="transition group-hover:translate-x-0.5">
                          →
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {recent.length > 0 && (
            <div className="mt-10">
              <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--line)] pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--ink)]">
                    Recently published
                  </h2>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Live on the site — open, revise, or move to the bin.
                  </p>
                </div>
              </div>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2">
                {recent.map((a) => {
                  const spine =
                    a.journal.coverColor || "var(--accent)";
                  const publishedLabel = a.publishedAt
                    ? new Date(a.publishedAt).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })
                    : null;
                  return (
                    <li
                      key={a.id}
                      className="flex min-w-0 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-[var(--line)] transition hover:shadow-md hover:ring-[var(--accent)]/30"
                    >
                      <span
                        aria-hidden
                        className="w-1.5 shrink-0 self-stretch"
                        style={{ background: spine }}
                      />
                      <div className="min-w-0 flex-1 p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--accent)]">
                            {a.submission?.manuscriptId ?? "Manual"}
                          </span>
                          {publishedLabel ? (
                            <span className="text-[10px] font-medium text-[var(--muted)]">
                              {publishedLabel}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-2.5 line-clamp-2 font-[family-name:var(--font-display)] text-[15px] font-semibold leading-snug text-[var(--ink)]">
                          {a.title}
                        </p>
                        <p className="mt-1.5 truncate text-xs text-[var(--muted)]">
                          {a.journal.title}
                          {a.submission?.author?.name
                            ? ` · ${a.submission.author.name}`
                            : ""}
                        </p>
                        <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--line)] pt-3">
                          <Link
                            href={`/articles/${a.slug}`}
                            target="_blank"
                            className="text-xs font-bold text-[var(--accent)] hover:underline"
                          >
                            Open article →
                          </Link>
                          {a.submission?.id && (
                            <button
                              type="button"
                              className="text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                              onClick={() => askDeleteArticle(a, true)}
                            >
                              Edit manuscript
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-xs font-semibold text-rose-700 hover:underline"
                            onClick={() => askDeleteArticle(a, false)}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {!selected && success && (
          <p className="mt-4 rounded-lg border border-[var(--accent)]/20 bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent)]">
            {success}
          </p>
        )}
      </div>

      {selected
        ? createPortal(
            <div
              className="publish-workspace-overlay fixed inset-0 z-[200] flex flex-col bg-[var(--ink)]/55 p-0 sm:p-3 print:static print:bg-white print:p-0"
              role="dialog"
              aria-modal="true"
              aria-labelledby="publish-workspace-title"
            >
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-none bg-white shadow-2xl sm:rounded-2xl print:h-auto print:overflow-visible print:rounded-none print:shadow-none">
                <div className="publish-workspace-chrome flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] bg-white px-4 py-4 sm:px-6">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                      Nahda article template
                    </p>
                    <h2
                      id="publish-workspace-title"
                      className="mt-1 font-[family-name:var(--font-display)] text-2xl text-[var(--ink)]"
                    >
                      {selected.manuscriptId}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {selected.journal.title} · {selected.author.email}
                      {draftDirty
                        ? " · Unsaved"
                        : autosaveNote
                          ? ` · ${autosaveNote}`
                          : " · Autosaves as you edit"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selected.manuscriptUrl && (
                      <a
                        href={selected.manuscriptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary !px-3 !py-2 text-xs"
                      >
                        Manuscript file
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn-secondary !px-3 !py-2 text-xs"
                      onClick={() => setDetailsOpen(true)}
                    >
                      Article details
                    </button>
                    <button
                      type="button"
                      className="btn-secondary !px-3 !py-2 text-xs"
                      onClick={printPreview}
                    >
                      Print preview
                    </button>
                    <button
                      type="button"
                      className="btn-primary !px-3 !py-2 text-xs"
                      disabled={publishing || uploadingPdf}
                      onClick={() => void closeWorkspace()}
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 py-4 sm:px-6 print:overflow-visible print:px-0 print:py-0">
                  {error && (
                    <p className="mb-4 shrink-0 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 print:hidden">
                      {error}
                    </p>
                  )}
                  {success && (
                    <p className="mb-4 shrink-0 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 print:hidden">
                      {success}
                    </p>
                  )}

              <form
                onSubmit={(e) => e.preventDefault()}
                className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden print:hidden"
              >
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="mx-auto max-w-[1040px] space-y-4 pb-6">
                    <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[#e8edf2] p-3 shadow-sm sm:p-5">
                      <div className="mb-3 flex flex-wrap items-start justify-between gap-2 print:hidden">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
                            Live journal page · click any text to edit
                          </p>
                          <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-[var(--muted)]">
                            Click in the abstract or body, then use the format
                            toolbar (font, size, color, lists, table, image).
                            Click a table caption, then the angle button, to cycle
                            portrait, landscape, 180°, and 270°. Drag the edges to fit the page;
                            double-click for rows and columns. Use Article details
                            for PDF and publish.
                            {selected.manuscriptReadyAt
                              ? " A draft is already loaded from Full manuscripts."
                              : selected.productionBody?.trim()
                                ? " A saved body is loaded."
                                : ""}
                          </p>
                        </div>
                        <Link
                          href={`/admin/manuscripts?id=${selected.id}`}
                          className="btn-secondary !px-3 !py-2 text-xs"
                        >
                          Open Full manuscripts
                        </Link>
                      </div>
                      <div className="mb-4 print:hidden">
                        <ManuscriptImportPanel
                          hasExistingBody={Boolean(htmlToPlainText(form.body))}
                          onError={setError}
                          onImported={(result) =>
                            setForm((f) => ({
                              ...f,
                              body: result.body,
                              figures: [],
                            }))
                          }
                        />
                      </div>
                      <div className="mb-2 print:hidden">
                        <TemplateFormatToolbar
                          scopeRef={templateScopeRef}
                          onError={setError}
                          journalPrimary={
                            journalArticlePalette(
                              selected.journal.coverColor,
                              selected.journal.slug ||
                                selected.journal.shortTitle,
                            ).primary
                          }
                          onFigureAdded={(figure) =>
                            setForm((f) => ({
                              ...f,
                              figures: [...f.figures, figure],
                            }))
                          }
                          onFigureRemoved={(url) =>
                            setForm((f) => ({
                              ...f,
                              figures: f.figures.filter((fig) => fig.url !== url),
                            }))
                          }
                          onFigureReplaced={(previousUrl, replacement) =>
                            setForm((f) => {
                              if (previousUrl) {
                                return {
                                  ...f,
                                  figures: f.figures.map((fig) =>
                                    fig.url === previousUrl
                                      ? {
                                          ...replacement,
                                          id: fig.id,
                                          caption:
                                            fig.caption || replacement.caption,
                                        }
                                      : fig,
                                  ),
                                };
                              }
                              const slotCaption = replacement.caption.trim();
                              const idx = f.figures.findIndex(
                                (fig) =>
                                  fig.caption.trim() === slotCaption ||
                                  (slotCaption &&
                                    slotCaption.startsWith(fig.caption.trim())),
                              );
                              if (idx >= 0) {
                                const next = [...f.figures];
                                next[idx] = {
                                  ...replacement,
                                  id: next[idx].id,
                                  caption:
                                    next[idx].caption || replacement.caption,
                                };
                                return { ...f, figures: next };
                              }
                              return {
                                ...f,
                                figures: [...f.figures, replacement],
                              };
                            })
                          }
                        />
                      </div>
                      <div
                        ref={templateScopeRef}
                        className="mx-auto w-full max-w-[960px] overflow-hidden bg-white shadow-sm"
                      >
                      <NahdaArticleTemplate
                        wide
                        editable
                        onEditableChange={(patch) => {
                          setForm((f) => {
                            const next = { ...f };
                            if (patch.title != null) next.title = patch.title;
                            if (patch.abstract != null) {
                              next.abstract = patch.abstract;
                            }
                            if (patch.body != null) next.body = patch.body;
                            if (patch.articleType != null) {
                              next.articleType = patch.articleType;
                            }
                            if (patch.volume != null) next.volume = patch.volume;
                            if (patch.issue != null) next.issue = patch.issue;
                            if (patch.pages != null) next.pages = patch.pages;
                            if (patch.doi != null) next.doi = patch.doi;
                            if (patch.keywordsText != null) {
                              next.keywords = patch.keywordsText;
                            }
                            if (patch.affiliationsText != null) {
                              next.affiliations = patch.affiliationsText;
                            }
                            if (patch.authorsText != null) {
                              const names = patch.authorsText
                                .split(/,| & | and /i)
                                .map((s) => s.trim())
                                .filter(Boolean);
                              next.authorEntries = (
                                names.length ? names : [""]
                              ).map((name, i) => ({
                                name,
                                orcid: f.authorEntries[i]?.orcid ?? "",
                              }));
                            }
                            return next;
                          });
                        }}
                        journalTitle={selected.journal.title}
                        journalShortTitle={selected.journal.shortTitle}
                        journalSlug={selected.journal.slug}
                        coverColor={selected.journal.coverColor}
                        journalUrl={`/journals/${selected.journal.slug}`}
                        articleUrl={`/articles/${slugify(form.title)}`}
                        manuscriptId={selected.manuscriptId}
                        title={form.title}
                        authors={previewAuthors}
                        affiliations={previewAffiliations}
                        abstract={form.abstract}
                        body={form.body}
                        keywords={previewKeywords}
                        articleType={form.articleType}
                        doi={form.doi}
                        volume={form.volume}
                        issue={form.issue}
                        pages={form.pages}
                        receivedAt={previewDates.receivedAt}
                        acceptedAt={previewDates.acceptedAt}
                        publishedAt={previewDates.publishedAt}
                        license={form.license}
                        openAccess={form.openAccess}
                        logoUrl={
                          form.logoUrl ||
                          selected.journal.coverImageUrl ||
                          null
                        }
                        funding={selected.funding}
                        conflictOfInterest={selected.conflictOfInterest}
                        supplementaryHref={
                          form.supplementary.length
                            ? supplementaryPath(slugify(form.title) || "article")
                            : undefined
                        }
                      />
                      </div>
                    </div>
                  </div>
                </div>
              </form>

              <div className="hidden print:block" aria-hidden>
                {renderArticleTemplate()}
              </div>

              {detailsOpen
                ? createPortal(
                    <div
                      className="fixed inset-0 z-[220] flex items-end justify-center bg-[var(--ink)]/60 p-0 sm:items-center sm:p-4 print:hidden"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="publish-details-title"
                    >
                      <button
                        type="button"
                        className="absolute inset-0 cursor-default"
                        aria-label="Close article details"
                        onClick={() => setDetailsOpen(false)}
                      />
                      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
                        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
                          <div>
                            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                              Publishing details
                            </p>
                            <h3
                              id="publish-details-title"
                              className="mt-1 font-[family-name:var(--font-display)] text-xl text-[var(--ink)]"
                            >
                              {selected.manuscriptId}
                            </h3>
                            <p className="mt-1 text-xs text-[var(--muted)]">
                              Title, authors, dates, volume, issue, PDF, and
                              publish
                            </p>
                          </div>
                          <button
                            type="button"
                            className="rounded-full bg-[var(--surface)] px-3 py-1.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--line)]"
                            onClick={() => setDetailsOpen(false)}
                          >
                            Done
                          </button>
                        </div>
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)]/60 p-4">
                    <p className="text-xs font-semibold text-[var(--ink)]">
                      Journal logo
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Uses this journal&apos;s logo from Admin → Journals when
                      available. You can override it for this article.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      {form.logoUrl || selected.journal.coverImageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={
                            form.logoUrl ||
                            selected.journal.coverImageUrl ||
                            ""
                          }
                          alt="Logo preview"
                          className="h-10 w-auto max-w-[140px] rounded border border-[var(--line)] bg-white object-contain p-1"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-semibold text-white">
                          N
                        </div>
                      )}
                      <label className="btn-secondary cursor-pointer !px-3 !py-2 text-xs">
                        {uploadingLogo ? "Uploading…" : "Override logo"}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          disabled={uploadingLogo}
                          onChange={(e) =>
                            void onLogoUpload(e.target.files?.[0] ?? null)
                          }
                        />
                      </label>
                      {form.logoUrl &&
                        form.logoUrl !==
                          (selected.journal.coverImageUrl || "") && (
                          <button
                            type="button"
                            className="text-xs font-semibold text-[var(--muted)] underline"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                logoUrl: selected.journal.coverImageUrl || "",
                              }))
                            }
                          >
                            Use journal logo
                          </button>
                        )}
                    </div>
                  </div>

                  <label className="field">
                    <span>Title</span>
                    <input
                      required
                      value={form.title}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, title: e.target.value }))
                      }
                    />
                    <span className="mt-1 block text-[11px] text-[var(--muted)]">
                      Pre-filled from the accepted submission
                    </span>
                  </label>
                  <div>
                    <div className="flex items-end justify-between gap-3">
                      <span className="text-sm font-medium text-[var(--ink)]">
                        Authors &amp; ORCID
                      </span>
                      <button
                        type="button"
                        className="text-xs font-semibold text-[var(--accent)] hover:underline"
                        onClick={addAuthorEntry}
                      >
                        Add author
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Each ORCID is bound to that author’s name and shows as
                      the green iD mark in preview and on the published paper.
                    </p>
                    <div className="mt-2 space-y-2">
                      {form.authorEntries.map((row, i) => {
                        const bound = normalizeOrcid(row.orcid);
                        return (
                          <div
                            key={`author-${i}`}
                            className="rounded-xl border border-[var(--line)] bg-white p-3"
                          >
                            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                              <label className="field !mb-0">
                                <span>Name</span>
                                <input
                                  required
                                  value={row.name}
                                  placeholder="Julian M. Yabut"
                                  onChange={(e) =>
                                    updateAuthorEntry(i, "name", e.target.value)
                                  }
                                />
                              </label>
                              <label className="field !mb-0">
                                <span>ORCID</span>
                                <input
                                  value={row.orcid}
                                  placeholder="0000-0002-1825-0097"
                                  autoComplete="off"
                                  inputMode="text"
                                  onChange={(e) =>
                                    updateAuthorEntry(i, "orcid", e.target.value)
                                  }
                                />
                              </label>
                              <div className="flex items-end">
                                <button
                                  type="button"
                                  className="mb-[1px] rounded-lg border border-[var(--line)] px-2.5 py-2 text-xs text-[var(--muted)] hover:border-rose-200 hover:text-rose-700 disabled:opacity-40"
                                  onClick={() => removeAuthorEntry(i)}
                                  disabled={form.authorEntries.length <= 1}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                            {row.name.trim() ? (
                              <p className="mt-2 text-[12.5px] leading-relaxed">
                                <AuthorOrcidLine
                                  authors={[
                                    formatAuthorWithOrcid(row.name, row.orcid),
                                  ]}
                                  correspondingLast={false}
                                />
                                {bound ? (
                                  <span className="ml-2 align-middle text-[10px] text-[var(--muted)]">
                                    linked
                                  </span>
                                ) : row.orcid.trim() ? (
                                  <span className="ml-2 align-middle text-[10px] text-amber-700">
                                    Enter a valid ORCID to bind the iD
                                  </span>
                                ) : (
                                  <span className="ml-2 inline-flex items-center gap-1 align-middle text-[10px] text-[var(--muted)]">
                                    <OrcidIdIcon className="h-3 w-3 opacity-40" />
                                    Add ORCID to show the iD
                                  </span>
                                )}
                              </p>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    {previewAuthors.length > 0 ? (
                      <div className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--surface)]/70 px-3 py-2.5">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                          Name line preview
                        </p>
                        <p className="mt-1.5 text-[13.5px] leading-relaxed">
                          <AuthorOrcidLine
                            authors={previewAuthors}
                            affiliations={form.affiliations
                              .split("\n")
                              .map((s) => s.trim())
                              .filter(Boolean)}
                          />
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <label className="field">
                    <span>Affiliations (one per line)</span>
                    <textarea
                      rows={2}
                      value={form.affiliations}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          affiliations: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <RichTextField
                    label="Abstract"
                    value={form.abstract}
                    onChange={(abstract) =>
                      setForm((f) => ({ ...f, abstract }))
                    }
                    hint="Pre-filled from the accepted submission. Use the toolbar to bold, italicize, or justify."
                  />
                  <label className="field">
                    <span>Keywords (comma-separated)</span>
                    <input
                      value={form.keywords}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, keywords: e.target.value }))
                      }
                    />
                  </label>
<div className="space-y-3">
                      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)]/50 p-4">
                        <p className="text-xs font-semibold text-[var(--ink)]">
                          PDF for authors
                        </p>
                        <p className="mt-1 text-[11px] text-[var(--muted)]">
                          The published file is bound to the article page.
                          Authors get the site article link and PDF download in
                          email — not a raw Cloudinary URL.
                        </p>
                        <div className="mt-3 flex flex-col gap-2">
                          <label className="btn-primary cursor-pointer !px-3 !py-2 text-center text-xs">
                            {uploadingPdf && pdfKind !== "generated"
                              ? "Uploading…"
                              : "Upload cleaned Print PDF"}
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              className="hidden"
                              disabled={uploadingPdf || publishing}
                              onChange={(e) => {
                                const input = e.currentTarget;
                                void onPdfUpload(input.files?.[0] ?? null);
                              }}
                            />
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="btn-secondary !px-3 !py-2 text-xs"
                              onClick={printPreview}
                            >
                              Print preview
                            </button>
                            <button
                              type="button"
                              className="btn-secondary !px-3 !py-2 text-xs"
                              disabled={uploadingPdf || publishing}
                              onClick={() => void onGeneratePdf()}
                            >
                              {uploadingPdf && pdfKind === "generated"
                                ? "Generating PDF…"
                                : "Proof generated PDF"}
                            </button>
                          </div>
                        </div>
                        {form.pdfUrl ? (
                          <p className="mt-2 text-[11px] text-emerald-800">
                            {pdfKind === "uploaded"
                              ? `Uploaded${uploadedPdfName ? ` (${uploadedPdfName})` : ""} ready: `
                              : "Generated PDF ready: "}
                            <a
                              href={form.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="font-semibold underline"
                            >
                              open file
                            </a>
                          </p>
                        ) : null}
                      </div>

                      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)]/50 p-4">
                        <p className="text-xs font-semibold text-[var(--ink)]">
                          Supplementary material
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                          Files uploaded here stay with this paper. The article
                          links to its own supplementary page.
                        </p>
                        <label className="btn-secondary mt-3 cursor-pointer !px-3 !py-2 text-center text-xs">
                          {uploadingSupplementary
                            ? "Uploading…"
                            : "Upload supplementary files"}
                          <input
                            type="file"
                            multiple
                            className="hidden"
                            disabled={uploadingSupplementary || publishing}
                            onChange={(e) => {
                              const input = e.currentTarget;
                              void onSupplementaryUpload(input.files).finally(() => {
                                input.value = "";
                              });
                            }}
                          />
                        </label>
                        {form.supplementary.length ? (
                          <ul className="mt-3 space-y-2">
                            {form.supplementary.map((file) => (
                              <li
                                key={file.id}
                                className="rounded-lg border border-[var(--line)] bg-white p-2"
                              >
                                <input
                                  value={file.label}
                                  onChange={(e) =>
                                    setForm((f) => ({
                                      ...f,
                                      supplementary: f.supplementary.map((item) =>
                                        item.id === file.id
                                          ? { ...item, label: e.target.value }
                                          : item,
                                      ),
                                    }))
                                  }
                                  className="w-full rounded border border-[var(--line)] px-2 py-1 text-xs text-[var(--ink)]"
                                  aria-label="Supplementary file label"
                                />
                                <div className="mt-1 flex items-center justify-between gap-2">
                                  <a
                                    href={file.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="truncate text-[11px] text-[var(--accent)] underline"
                                  >
                                    {file.fileName}
                                  </a>
                                  <button
                                    type="button"
                                    className="shrink-0 text-[11px] font-semibold text-rose-700"
                                    onClick={() =>
                                      setForm((f) => ({
                                        ...f,
                                        supplementary: f.supplementary.filter(
                                          (item) => item.id !== file.id,
                                        ),
                                      }))
                                    }
                                  >
                                    Remove
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-2 text-[11px] text-[var(--muted)]">
                            No supplementary files yet.
                          </p>
                        )}
                      </div>

                      <div className="space-y-3 rounded-xl border border-[var(--line)] bg-white p-4">
                        <label className="field">
                          <span>Article type</span>
                          <input
                            required
                            value={form.articleType}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                articleType: e.target.value,
                              }))
                            }
                          />
                        </label>
                        <label className="field">
                          <span>NID (auto-assigned)</span>
                          <input
                            value={form.doi}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, doi: e.target.value }))
                            }
                            placeholder="10.58000/ajs.2026.0142"
                          />
                          <p className="text-[11px] text-[var(--muted)]">
                            Assigned on publish
                            {form.doi ? (
                              <>
                                {" "}
                                ·{" "}
                                <code className="rounded bg-[var(--surface)] px-1">
                                  {nidPath(form.doi)}
                                </code>
                              </>
                            ) : null}
                          </p>
                        </label>
                        <div className="grid grid-cols-1 gap-3">
                          <label className="field">
                            <span>Received</span>
                            <input
                              type="date"
                              value={form.receivedAt}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  receivedAt: e.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Accepted</span>
                            <input
                              type="date"
                              value={form.acceptedAt}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  acceptedAt: e.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Published</span>
                            <input
                              type="date"
                              value={form.publishedAt}
                              onChange={(e) => {
                                const publishedAt = e.target.value;
                                const placement = numberedIssuePlacement({
                                  publishedAt: publishedAt || new Date(),
                                  frequency: selected.journal.frequency,
                                  foundedYear: selected.journal.foundedYear,
                                });
                                setForm((f) => ({
                                  ...f,
                                  publishedAt,
                                  volume: placement.volume,
                                  issue: placement.issue,
                                }));
                              }}
                            />
                          </label>
                          <label className="field">
                            <span>
                              ISSN{" "}
                              <span className="font-normal text-[var(--muted)]">
                                (optional)
                              </span>
                            </span>
                            <input
                              value={form.issn}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  issn: e.target.value,
                                }))
                              }
                              placeholder="Not assigned yet"
                              autoComplete="off"
                            />
                          </label>
                        </div>
                        <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)]/40 p-3">
                          <p className="text-xs font-semibold text-[var(--ink)]">
                            Issue assignment
                          </p>
                          <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                            Volume and issue number follow the publish date and{" "}
                            {selected.journal.frequency?.toLowerCase() ||
                              "the"}{" "}
                            schedule of{" "}
                            <strong>{selected.journal.title}</strong>.
                          </p>
                          {selectedJournalIssues.length > 0 ? (
                            <label className="field">
                              <span>Existing issues in this journal</span>
                              <select
                                value={
                                  matchedIssue
                                    ? `${matchedIssue.journalId}::${matchedIssue.key}`
                                    : "__date__"
                                }
                                onChange={(e) => {
                                  const value = e.target.value;
                                  if (value === "__date__") {
                                    const placement = numberedIssuePlacement({
                                      publishedAt:
                                        form.publishedAt || new Date(),
                                      frequency: selected.journal.frequency,
                                      foundedYear:
                                        selected.journal.foundedYear,
                                    });
                                    setForm((f) => ({
                                      ...f,
                                      volume: placement.volume,
                                      issue: placement.issue,
                                    }));
                                    return;
                                  }
                                  const found = selectedJournalIssues.find(
                                    (row) =>
                                      `${row.journalId}::${row.key}` === value,
                                  );
                                  if (!found) return;
                                  setForm((f) => ({
                                    ...f,
                                    volume:
                                      found.volume && found.volume !== "—"
                                        ? found.volume
                                        : "",
                                    issue:
                                      found.issue && found.issue !== "—"
                                        ? found.issue
                                        : "",
                                  }));
                                }}
                              >
                                <option value="__date__">
                                  Issue for this publish date
                                  {suggestedPlacement
                                    ? ` (Vol. ${suggestedPlacement.volume} · Issue ${suggestedPlacement.issue})`
                                    : ""}
                                </option>
                                {selectedJournalIssues.map((row) => (
                                  <option
                                    key={`${row.journalId}-${row.key}`}
                                    value={`${row.journalId}::${row.key}`}
                                  >
                                    {row.title} · {row.intervalLabel} ·{" "}
                                    {row.articleCount} article
                                    {row.articleCount === 1 ? "" : "s"}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                          <p className="rounded-lg bg-white px-3 py-2 text-[11px] leading-relaxed text-[var(--muted)] ring-1 ring-[var(--line)]">
                            {matchedIssue
                              ? `Will be added to ${matchedIssue.title} (${matchedIssue.intervalLabel}). Currently ${matchedIssue.articleCount} article${matchedIssue.articleCount === 1 ? "" : "s"}; this publish makes ${matchedIssue.articleCount + 1}.`
                              : suggestedPlacement
                                ? `Will count toward Vol. ${suggestedPlacement.volume} · Issue ${suggestedPlacement.issue} of ${selected.journal.title}.`
                                : "Set a volume and issue number."}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <label className="field">
                            <span>Volume</span>
                            <input
                              value={form.volume}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  volume: e.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Issue</span>
                            <input
                              value={form.issue}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  issue: e.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Pages</span>
                            <input
                              value={form.pages}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  pages: e.target.value,
                                }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>License</span>
                            <input
                              value={form.license}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  license: e.target.value,
                                }))
                              }
                            />
                          </label>
                        </div>
                        <div className="flex flex-col gap-2 text-sm">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={form.openAccess}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  openAccess: e.target.checked,
                                }))
                              }
                            />
                            Open access
                          </label>
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={form.isFeatured}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  isFeatured: e.target.checked,
                                }))
                              }
                            />
                            Feature on homepage
                          </label>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={printPreview}
                        >
                          Print preview
                        </button>
                        {pdfKind === "uploaded" && form.pdfUrl ? (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={publishing || uploadingPdf}
                            onClick={() => void onPublish("uploaded")}
                          >
                            {uploadedPublishLabel}
                          </button>
                        ) : (
                          <label
                            className={`btn-primary cursor-pointer text-center ${
                              publishing || uploadingPdf
                                ? "pointer-events-none opacity-60"
                                : ""
                            }`}
                          >
                            {uploadingPdf && pdfKind !== "generated"
                              ? "Uploading PDF…"
                              : uploadedPublishLabel}
                            <input
                              ref={cleanedPdfInputRef}
                              type="file"
                              accept="application/pdf,.pdf"
                              className="hidden"
                              disabled={publishing || uploadingPdf}
                              onChange={(e) =>
                                void onUploadAndPublish(
                                  e.currentTarget.files?.[0] ?? null,
                                )
                              }
                            />
                          </label>
                        )}
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={publishing || uploadingPdf}
                          onClick={() => void onPublish("generated")}
                        >
                          {generatedPublishLabel}
                        </button>
                      </div>
                    </div>
                        </div>
                      </div>
                    </div>,
                    document.body,
                  )
                : null}

                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {selected
        ? createPortal(
            <div
              ref={pdfSourceRef}
              className="nahda-pdf-source nahda-pdf-print"
              aria-hidden
            >
              {renderArticleTemplate()}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
