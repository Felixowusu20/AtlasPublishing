/**
 * Nahda Identifier (NID) — pure helpers safe for client + server.
 * Not a Crossref/DOI Agency DOI. Stored in PublishedArticle.doi for compatibility.
 *
 * DB operations live in `@/lib/doi-db` so browser bundles never pull in `pg`.
 */

import { getAppBaseUrlOptional } from "@/lib/app-url";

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

/** Optional dedicated resolver origin, e.g. `https://nid.nahda.aha` (serial-only paths). */
export function nidResolverOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN?.trim();
  if (!raw) return null;
  return raw.replace(/\/$/, "");
}

export function nidResolverHostname(): string | null {
  const origin = nidResolverOrigin();
  if (!origin) return null;
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Cite and display without the publishing domain, e.g. `nid/njst.2026.0007`. */
export function nidDisplayId(id: string): string {
  const normalized = normalizeDoi(id);
  if (!normalized || normalized === "pending") return "";
  if (normalized.startsWith(`${DEFAULT_NID_PREFIX}/`)) return normalized;
  const serial = publicationSerialKey(normalized);
  return serial ? `${DEFAULT_NID_PREFIX}/${serial}` : normalized;
}

/**
 * Link target for a NID: `https://nid.your.tld/njst.2026.0007` when configured,
 * otherwise same-site `/nid/njst.2026.0007`.
 */
export function nidResolverUrl(id: string): string {
  const serial =
    nidPathSuffix(id) || publicationSerialKey(id) || normalizeDoi(id);
  if (!serial) return nidPath(id);
  const origin = nidResolverOrigin();
  if (origin) return `${origin}/${serial}`;
  return nidPath(id);
}

/** Absolute resolver URL (emails, meta, sitemaps). */
export function nidAbsoluteUrl(id: string): string {
  const resolved = nidResolverUrl(id);
  if (/^https?:\/\//i.test(resolved)) return resolved;
  const base = getAppBaseUrlOptional() || "http://localhost:3000";
  return `${base.replace(/\/$/, "")}${resolved.startsWith("/") ? resolved : `/${resolved}`}`;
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

/** doi.org URL only for real Crossref DOIs; otherwise NID resolver URL. */
export function doiToUrl(doi: string): string {
  const id = normalizeDoi(doi);
  if (isCrossrefDoi(id)) return `https://doi.org/${id}`;
  return nidAbsoluteUrl(id);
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
