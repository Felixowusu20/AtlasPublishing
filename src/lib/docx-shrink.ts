import JSZip from "jszip";

/** 1×1 PNG — keeps mammoth happy while dropping multi‑MB embedded photos. */
const TINY_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

function toUint8Array(input: ArrayBuffer | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * Word stores figures as large files under word/media/. Import only needs text
 * and captions, so swap each media entry for a tiny placeholder to stay under
 * hosted upload limits (~4.5 MB on Vercel).
 */
export async function shrinkDocxEmbeddedMedia(
  input: ArrayBuffer | Uint8Array,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(toUint8Array(input));
  let touched = false;
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith("word/media/") || zip.files[name]?.dir) continue;
    zip.file(name, TINY_PNG);
    touched = true;
  }
  if (!touched) return toUint8Array(input);
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}

/** Browser upload: shrink before POST so large photo-heavy .docx files succeed on Vercel. */
export async function shrinkDocxFileForUpload(file: File): Promise<File> {
  const raw = await file.arrayBuffer();
  const shrunk = await shrinkDocxEmbeddedMedia(raw);
  if (shrunk.byteLength >= raw.byteLength * 0.92) return file;
  return new File([shrunk.slice()], file.name, {
    type:
      file.type ||
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}