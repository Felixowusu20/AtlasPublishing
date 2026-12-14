import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deprecatedHouseIdentifierToNid,
  expandNidLookupCandidates,
  isCrossrefDoi,
  nidDisplayId,
  nidResolverUrl,
  normalizeDoi,
  nidPath,
  nidPathSuffix,
} from "@/lib/doi";

test("nidPath drops duplicate nid prefix in URL", () => {
  assert.equal(nidPath("nid/tcsd.2026.0006"), "/nid/tcsd.2026.0006");
  assert.equal(nidPathSuffix("nid/tcsd.2026.0006"), "tcsd.2026.0006");
  assert.equal(nidPath("tcsd.2026.0006"), "/nid/tcsd.2026.0006");
});

test("expandNidLookupCandidates maps short path to stored NID", () => {
  const keys = expandNidLookupCandidates("tcsd.2026.0006");
  assert.ok(keys.includes("tcsd.2026.0006"));
  assert.ok(keys.includes("nid/tcsd.2026.0006"));
});

test("normalizeDoi rewrites retired 10.58000 house ids to nid", () => {
  assert.equal(
    normalizeDoi("10.58000/ajs.2026.0911"),
    "nid/ajs.2026.0911",
  );
  assert.equal(
    deprecatedHouseIdentifierToNid("10.58000/ajs.2026.0911"),
    "nid/ajs.2026.0911",
  );
  assert.equal(nidPath("10.58000/ajs.2026.0911"), "/nid/ajs.2026.0911");
});

test("nidDisplayId omits publishing domain", () => {
  assert.equal(nidDisplayId("nid/njst.2026.0007"), "nid/njst.2026.0007");
  assert.equal(nidDisplayId("njst.2026.0007"), "nid/njst.2026.0007");
});

test("nidResolverUrl uses dedicated origin when configured", () => {
  const prev = process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN;
  process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN = "https://nid.nahda.aha";
  try {
    assert.equal(
      nidResolverUrl("nid/njst.2026.0007"),
      "https://nid.nahda.aha/njst.2026.0007",
    );
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN;
    else process.env.NEXT_PUBLIC_NID_RESOLVER_ORIGIN = prev;
  }
});

test("house identifiers are never sent to doi.org", () => {
  assert.equal(isCrossrefDoi("nid/tcsd.2026.0006"), false);
  assert.equal(isCrossrefDoi("10.58000/ajs.2026.0911"), false);
  assert.equal(isCrossrefDoi("10.1234/abc"), true);
});