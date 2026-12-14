/**
 * Nahda Identifier (NID) — pure helpers safe for client + server.
 * Not a Crossref/DOI Agency DOI. Stored in PublishedArticle.doi for compatibility.
 *
 * DB operations live in `@/lib/doi-db` so browser bundles never pull in `pg`.
 */

export const DEFAULT_NID_PREFIX = "nid";

/** @deprecated Use DEFAULT_NID_PREFIX — kept for older imports. */
export const ATLAS_DOI_PREFIX = DEFAULT_NID_PREFIX;

const SERIAL_TAIL =
  /^([a-z][a-z0-9_-]{0,20}\.\d{4}\.\d{4})$/i;

const DEPRECATED_HOUSE_PREFIX = /^10\.58000\//i;

/** True when the raw value still uses the retired house DOI prefix. */
export function isDeprecatedHouseIdentifier(input: string): boolean {
  return DEPRECATED_HOUSE_PREFIX.test(normalizeRawIdentifier(input));
}

function normalizeRawIdentifier(input: string): string {
  return input
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .replace(/^https?:\/\/[^/]+\/nid\//i, "")
    .replace(/^nid:\s*/i, "")
    .replace(/^doi:\s*/i, "")
    .toLowerCase();
}

/**
 * Convert retired `10.58000/jcode.year.####` rows to `nid/jcode.year.####`.
 */
export function deprecatedHouseIdentifierToNid(input: string): string | null {
  const raw = normalizeRawIdentifier(input);
  if (!DEPRECATED_HOUSE_PREFIX.test(raw)) return null;
  const tail = raw.replace(DEPRECATED_HOUSE_PREFIX, "");
  const serial = tail.match(SERIAL_TAIL)?.[1];
  if (!serial) return null;
  return `${DEFAULT_NID_PREFIX}/${serial.toLowerCase()}`;
}

/**
 * Canonical serial for lookup, e.g. `tcsd.2026.0006` from
 * `nid/tcsd.2026.0006` or bare `tcsd.2026.0006`.
 */
export function publicationSerialKey(id: string): string | null {
  const normalized = normalizeDoi(id);
  if (!normalized) return null;

  const withPrefix = normalized.match(
    /^nid\/([a-z][a-z0-9_-]{0,20}\.\d{4}\.\d{4})$/i,
  );
  if (withPrefix) return withPrefix[1]!.toLowerCase();

  const bare = normalized.match(SERIAL_TAIL);
  return bare ? bare[1]!.toLowerCase() : null;
}

export type DoiSettingsRow = {
  id: string;
  prefix: string;
  label: string;
  publisherName: string;
  notes: string | null;
};

/**
 * Normalize an NID or legacy DOI string for lookup/storage.
 * Strips doi.org / nid: / doi: wrappers and lowercases.
 */
export function normalizeDoi(input: string): string {
  const normalized = normalizeRawIdentifier(input).replace(
    DEPRECATED_HOUSE_PREFIX,
    `${DEFAULT_NID_PREFIX}/`,
  );
  return normalized;
}

export const normalizeNid = normalizeDoi;

/** True Crossref-style DOI (10.xxxx/…). House NIDs are not this. */
export function isCrossrefDoi(input: string): boolean {
  const id = normalizeDoi(input);
  if (!id) return false;
  if (id.startsWith(`${DEFAULT_NID_PREFIX}/`)) return false;
  return /^10\.\d{4,9}\/\S+$/i.test(id);
}

/** Valid house NID or legacy Crossref-shaped id. */
export function isValidNidShape(input: string): boolean {
  const id = normalizeDoi(input);
  if (!id || id.length < 5 || !id.includes("/")) return false;
  if (isCrossrefDoi(id)) return true;
  return /^[a-z0-9][a-z0-9._-]{1,32}\/\S+$/i.test(id);
}

/** @deprecated Use isValidNidShape */
export function isValidDoiShape(input: string): boolean {
  return isValidNidShape(input);
}

/** Stored NID `nid/ajs.2026.0001` → URL suffix `ajs.2026.0001` (route is already `/nid/`). */
export function nidPathSuffix(id: string): string {
  const normalized = normalizeDoi(id);
  return normalized.replace(/^nid\//i, "");
}

/** Public Nahda NID path, e.g. `/nid/tcsd.2026.0006` for identifier `nid/tcsd.2026.0006`. */
export function nidPath(id: string): string {
  const tail = nidPathSuffix(id);
  return tail ? `/nid/${tail}` : "/nid";
}

/** Alternate forms when resolving `/nid/tcsd…` or pasted `nid/tcsd…` to a catalogue row. */
export function expandNidLookupCandidates(raw: string): string[] {
  const trimmed = raw.trim();
  const normalized = normalizeDoi(trimmed);
  if (!normalized) return [];

  const keys = new Set<string>();
  keys.add(normalized);
  keys.add(trimmed.toLowerCase());

  const withoutPrefix = normalized.replace(/^nid\//i, "");
  if (withoutPrefix && withoutPrefix !== normalized) {
    keys.add(withoutPrefix);
  }
  if (withoutPrefix && !normalized.startsWith(`${DEFAULT_NID_PREFIX}/`)) {
    keys.add(`${DEFAULT_NID_PREFIX}/${withoutPrefix}`);
  }
  if (!normalized.includes("/") && normalized.length > 3) {
    keys.add(`${DEFAULT_NID_PREFIX}/${normalized}`);
  }

  const serial = publicationSerialKey(normalized);
  if (serial) {
    keys.add(`${DEFAULT_NID_PREFIX}/${serial}`);
    keys.add(serial);
  }

  return [...keys].map((k) => normalizeDoi(k)).filter(Boolean);
}

/** @deprecated Use nidPath */
export function atlasDoiPath(doi: string): string {
  return nidPath(doi);
}

/** doi.org URL only for real Crossref DOIs; otherwise site NID path. */
export function doiToUrl(doi: string): string {
  const id = normalizeDoi(doi);
  if (isCrossrefDoi(id)) return `https://doi.org/${id}`;
  return nidPath(id);
}

/** Human label for citations / UI. */
export function identifierLabel(id?: string | null): "NID" | "DOI" {
  if (id && isCrossrefDoi(id)) return "DOI";
  return "NID";
}

/** Journal suffix code, e.g. journal doiPrefix `nid/ajs` → `ajs`. */
export function journalDoiCode(journal: {
  doiPrefix?: string | null;
  shortTitle: string;
}): string {
  const journalPrefix = journal.doiPrefix
    ? normalizeDoi(journal.doiPrefix.replace(/\/?$/, ""))
    : "";
  if (journalPrefix.includes("/")) {
    return journalPrefix.split("/").pop()!.toLowerCase();
  }
  if (journalPrefix) {
    return journalPrefix.toLowerCase();
  }
  return (
    journal.shortTitle.replace(/[^A-Za-z0-9]/g, "").toLowerCase().slice(0, 6) ||
    "nah"
  );
}

/** `nid/ajs.2026.0142` */
export function formatNid(
  journalCode: string,
  year: number,
  serial: number,
  prefix = DEFAULT_NID_PREFIX,
): string {
  return `${prefix}/${journalCode}.${year}.${String(serial).padStart(4, "0")}`;
}

/** @deprecated Use formatNid */
export function formatAtlasDoi(
  journalCode: string,
  year: number,
  serial: number,
  prefix = DEFAULT_NID_PREFIX,
): string {
  return formatNid(journalCode, year, serial, prefix);
}

/** Extract serial from `prefix/code.year.####`. */
export function serialFromNid(
  id: string,
  journalCode: string,
  year: number,
  prefix: string,
): number {
  const re = new RegExp(
    `^${prefix.replace(/\./g, "\\.")}/${journalCode}\\.${year}\\.(\\d+)$`,
    "i",
  );
  const m = normalizeDoi(id).match(re);
  return m ? Number.parseInt(m[1], 10) : 0;
}
