import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { shrinkDocxEmbeddedMedia } from "@/lib/docx-shrink";

test("shrinkDocxEmbeddedMedia replaces word/media with tiny placeholders", async () => {
  const dir = "/Users/insight/Documents/Confidentials/NahdaDB";
  let buf: Buffer | null = null;
  try {
    const name = readdirSync(dir).find(
      (f) => f.includes("Undruggable") && f.endsWith(".docx") && !f.startsWith(".~"),
    );
    if (name) buf = readFileSync(path.join(dir, name));
  } catch {
    return;
  }
  if (!buf || buf.length < 1_000_000) return;

  const shrunk = await shrinkDocxEmbeddedMedia(buf);
  assert.ok(shrunk.byteLength < buf.length / 10);
  assert.ok(shrunk.byteLength < 500_000);
});