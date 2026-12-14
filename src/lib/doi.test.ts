import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expandNidLookupCandidates,
  isCrossrefDoi,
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
  assert.ok(keys.includes("10.58000/tcsd.2026.0006"));
});

test("legacy house 10.58000 ids are not treated as Crossref DOIs", () => {
  assert.equal(isCrossrefDoi("10.58000/ajs.2026.0911"), false);
  assert.equal(isCrossrefDoi("nid/tcsd.2026.0006"), false);
  assert.equal(isCrossrefDoi("10.1234/abc"), true);
});