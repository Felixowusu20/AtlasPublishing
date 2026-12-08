/** Resize handles + width helpers for figures/tables in manuscript-wysiwyg. */

import {
  layoutRotatedFigure,
  readTableAngle,
  tableAngleLabel,
} from "@/lib/nahda-table-orient";

export const FIGURE_HANDLES = ["nw", "ne", "sw", "se", "e", "w"] as const;
export type FigureHandle = (typeof FIGURE_HANDLES)[number];

export const LOCAL_IMAGE_ACCEPT =
  "image/png,image/jpeg,image/jpg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg";

export function isLocalImageFile(file: File): boolean {
  return (
    /image\/(png|jpe?g|webp|gif|svg\+xml)/i.test(file.type) ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name)
  );
}

export function clearFigureSelection(root: HTMLElement | null) {
  root
    ?.querySelectorAll("figure.nahda-fig-selected")
    .forEach((fig) => {
      fig.classList.remove("nahda-fig-selected");
      fig.querySelectorAll(".nahda-fig-chrome").forEach((n) => n.remove());
    });
}

export function setFigureWidthPct(figure: HTMLElement, pct: number) {
  const clamped = Math.min(100, Math.max(18, Math.round(pct)));
  figure.style.width = `${clamped}%`;
  figure.style.maxWidth = "100%";
  figure.style.marginInline = clamped >= 96 ? "0" : "auto";
  const hasImg = Boolean(figure.querySelector(":scope > img"));
  const hasTable = Boolean(figure.querySelector("table"));
  figure.classList.toggle("figure-full", hasImg && clamped >= 96);
  figure.classList.toggle("table-full", hasTable && clamped >= 96);
  const img = figure.querySelector(":scope > img");
  if (img instanceof HTMLImageElement) {
    img.style.width = "100%";
    img.style.height = "auto";
    img.style.maxWidth = "100%";
  }
  const angle = readTableAngle(figure);
  const table = figure.querySelector("table");
  if (table instanceof HTMLElement && angle === 0) {
    table.style.width = "100%";
    table.style.maxWidth = "100%";
  }
  if (angle !== 0) layoutRotatedFigure(figure);
}

function isResizableFigure(figure: HTMLElement): boolean {
  if (figure.tagName !== "FIGURE") return false;
  if (figure.querySelector("table, .nahda-table-wrap")) return true;
  return isFigureImageReuploadSlot(figure);
}

export function isFigureToolbarTarget(figure: HTMLElement): boolean {
  if (figure.tagName !== "FIGURE") return false;
  if (figure.querySelector("table, .nahda-table-wrap")) return true;
  return isFigureImageReuploadSlot(figure);
}

/** Click on image / placeholder (not caption) opens the figure toolbar. */
export function shouldSelectFigureToolbar(
  target: HTMLElement,
  figure: HTMLElement,
  root: HTMLElement,
): boolean {
  if (!root.contains(figure)) return false;
  if (!isFigureToolbarTarget(figure)) return false;
  if (target.closest("figcaption")) return false;
  if (target.closest(".nahda-fig-chrome, .nahda-fig-handle, [data-fig-action]")) {
    return false;
  }
  return true;
}

export function focusFigureCaption(figure: HTMLElement) {
  const cap = figure.querySelector("figcaption");
  if (!(cap instanceof HTMLElement)) return;
  cap.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(cap);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** Delete image (keep caption slot) or remove an empty placeholder figure. */
export function deleteFigureImageOrBlock(
  figure: HTMLElement,
  root?: HTMLElement | null,
): string | null {
  const url = readFigureImageUrl(figure);
  if (url) return clearFigureImage(figure, root);
  figure.remove();
  if (root) clearFigureSelection(root);
  return null;
}

/** Image figure in the body (not a data table). */
export function isFigureImageReuploadSlot(figure: HTMLElement): boolean {
  if (figure.querySelector("table, .nahda-table-wrap")) return false;
  if (figure.querySelector(":scope > img")) return true;
  if (figure.classList.contains("table-full")) return false;
  if (figure.classList.contains("figure-full")) return true;
  const cap = figure.querySelector("figcaption")?.textContent ?? "";
  return /^\s*figure\b/i.test(cap);
}

/** Remove the image but keep the caption so the “Select image to insert” slot returns. */
export function clearFigureImage(
  figure: HTMLElement,
  root?: HTMLElement | null,
): string | null {
  const imgs = figure.querySelectorAll(":scope > img");
  if (!imgs.length) return null;
  const url = imgs[0]?.getAttribute("src") ?? null;
  imgs.forEach((img) => img.remove());
  figure.classList.add("figure-full");
  figure.style.width = "";
  figure.style.maxWidth = "";
  if (root) clearFigureSelection(root);
  return url;
}

export function readFigureImageUrl(figure: HTMLElement): string | null {
  return figure.querySelector(":scope > img")?.getAttribute("src") ?? null;
}

/** Suggested filename when saving a figure image (caption + URL extension). */
export function suggestFigureDownloadName(
  caption: string,
  imageUrl: string,
): string {
  const num = caption.match(/figure\s*(\d+)/i)?.[1];
  const base = num ? `figure-${num}` : "figure";
  const fromUrl = imageUrl.match(/\.(png|jpe?g|webp|gif|svg)(\?|#|$)/i)?.[1];
  const ext = (fromUrl ?? "png").toLowerCase().replace(/^jpeg$/, "jpg");
  const safe = base.replace(/[^\w.-]+/g, "-").replace(/-+/g, "-");
  return `${safe}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
}

/** Save the figure’s image file locally (not the whole article). */
export async function downloadFigureImage(
  figure: HTMLElement,
): Promise<boolean> {
  const url = readFigureImageUrl(figure);
  if (!url) return false;
  const filename = suggestFigureDownloadName(
    readFigureCaptionPlain(figure),
    url,
  );

  if (/^data:/i.test(url)) {
    try {
      const res = await fetch(url);
      triggerBlobDownload(await res.blob(), filename);
      return true;
    } catch {
      return false;
    }
  }

  if (url.includes("res.cloudinary.com")) {
    const href = `/api/files/view?${new URLSearchParams({
      url,
      download: filename,
    }).toString()}`;
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  }

  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error("fetch failed");
    triggerBlobDownload(await res.blob(), filename);
    return true;
  } catch {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.click();
    return false;
  }
}

/** Caption slot with no file attached yet — click should open the OS file picker. */
export function figureNeedsLocalUpload(figure: HTMLElement): boolean {
  return isFigureImageReuploadSlot(figure) && !readFigureImageUrl(figure);
}

export function readFigureCaptionPlain(figure: HTMLElement): string {
  return figure.querySelector("figcaption")?.textContent?.trim() ?? "";
}

/** Replace the image in an existing figure; caption in the body is kept. */
export function overwriteFigureImage(
  figure: HTMLElement,
  image: { url: string; caption?: string },
  options?: { fullWidth?: boolean },
): string {
  const captionText =
    readFigureCaptionPlain(figure) || image.caption?.trim() || "Figure";
  figure.querySelectorAll(":scope > img").forEach((node) => node.remove());

  const img = document.createElement("img");
  img.src = image.url;
  img.alt = captionText;
  img.style.width = "100%";
  img.style.height = "auto";
  img.style.maxWidth = "100%";

  const existingCap = figure.querySelector("figcaption");
  if (existingCap) {
    figure.insertBefore(img, existingCap);
  } else {
    figure.appendChild(img);
    const cap = document.createElement("figcaption");
    cap.textContent = captionText;
    figure.appendChild(cap);
  }

  const useFull =
    options?.fullWidth ?? figure.classList.contains("figure-full");
  figure.classList.toggle("figure-full", useFull);
  return captionText;
}

/** Select a figure/table and show drag handles (publish + manuscript editors). */
export type FigureToolbarOptions = {
  tableHint?: boolean;
  showSupplementary?: boolean;
};

export function selectResizableFigure(
  figure: HTMLElement,
  root: HTMLElement,
  options?: FigureToolbarOptions,
) {
  if (!isResizableFigure(figure) || !root.contains(figure)) return;
  clearFigureSelection(root);
  figure.classList.add("nahda-fig-selected");
  figure.style.position = figure.style.position || "relative";
  if (figure.querySelector(":scope > .nahda-fig-chrome")) return;

  const chrome = document.createElement("div");
  chrome.className = "nahda-fig-chrome";
  chrome.contentEditable = "false";
  chrome.setAttribute("data-nahda-ui", "1");

  const bar = document.createElement("div");
  bar.className = "nahda-fig-toolbar";
  const isTable = Boolean(figure.querySelector("table"));
  if (isTable) {
    const label = tableAngleLabel(readTableAngle(figure));
    bar.innerHTML =
      '<button type="button" data-fig-action="full">Full width</button>' +
      `<button type="button" data-fig-action="rotate">${label}</button>` +
      '<span data-fig-hint="1">Click to cycle portrait, landscape, 180°, and 270°</span>';
  } else {
    const hasImg = Boolean(figure.querySelector(":scope > img"));
    bar.innerHTML =
      `<button type="button" data-fig-action="replace">${hasImg ? "Replace" : "Upload image"}</button>` +
      (hasImg
        ? '<button type="button" data-fig-action="download">Download</button>'
        : "") +
      `<button type="button" data-fig-action="delete">${hasImg ? "Delete image" : "Remove"}</button>` +
      '<button type="button" data-fig-action="edit">Edit caption</button>' +
      '<button type="button" data-fig-action="full">Full / column</button>' +
      (options?.showSupplementary
        ? '<button type="button" data-fig-action="supplementary">Supplementary</button>'
        : "") +
      '<span data-fig-hint="1">Replace switches the image · Edit caption below</span>';
  }
  if (options?.tableHint && isTable) {
    const hint = bar.querySelector("[data-fig-hint]");
    if (hint) {
      hint.textContent =
        "Click the angle to cycle portrait, landscape, 180°, and 270°. Double-click for rows and columns.";
    }
  }
  chrome.appendChild(bar);

  for (const pos of FIGURE_HANDLES) {
    const handle = document.createElement("span");
    handle.className = `nahda-fig-handle nahda-fig-handle-${pos}`;
    handle.dataset.handle = pos;
    chrome.appendChild(handle);
  }
  figure.appendChild(chrome);
}

export function figureFromResizeHandle(
  handle: HTMLElement,
  root: HTMLElement,
): HTMLElement | null {
  const fig = handle.closest("figure");
  if (!(fig instanceof HTMLElement) || !root.contains(fig)) return null;
  return fig;
}

export function applyResizeDrag(
  fig: HTMLElement,
  handle: HTMLElement,
  startX: number,
  onDone: () => void,
) {
  const pos = (handle.dataset.handle || "e") as FigureHandle;
  const parentW = fig.parentElement?.clientWidth || fig.offsetWidth;
  const startW = fig.offsetWidth;
  const startPct = (startW / parentW) * 100;

  function onMove(ev: globalThis.MouseEvent) {
    const dx = ev.clientX - startX;
    const signed = pos === "w" || pos === "nw" || pos === "sw" ? -dx : dx;
    setFigureWidthPct(fig, startPct + (signed / parentW) * 100);
  }

  function onUp() {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    onDone();
  }

  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}
