import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deprecatedHouseIdentifierToNid,
  expandNidLookupCandidates,
  isCrossrefDoi,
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

test("house identifiers are never sent to doi.org", () => {
  assert.equal(isCrossrefDoi("nid/tcsd.2026.0006"), false);
  assert.equal(isCrossrefDoi("10.58000/ajs.2026.0911"), false);
  assert.equal(isCrossrefDoi("10.1234/abc"), true);
});