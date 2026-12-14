import assert from "node:assert/strict";
import { test } from "node:test";
import { expandNidLookupCandidates, nidPath, nidPathSuffix } from "@/lib/doi";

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