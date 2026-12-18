import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import mammoth from "mammoth";
import {
  ensureManuscriptHtml,
  hydrateBodyFiguresFromLibrary,
  htmlToPlainText,
  sanitizeManuscriptHtml,
  sliceHtmlFromIntroduction,
  sliceImportedDocxBody,
} from "@/lib/import-manuscript";

const UNDRUGGABLE_DOCX =
  "/Users/insight/Documents/Confidentials/NahdaDB/The Role of Computer Simulations in Targeting “Undruggable” Proteins.docx";

test("hydrates caption-only slots from grabbed figure library", () => {
  const body = `
    <figure class="figure-full"><figcaption>Figure 4. Accuracy tiers.</figcaption></figure>
    <p>text</p>
  `;
  const out = hydrateBodyFiguresFromLibrary(body, [
    { url: "https://cdn.example.com/f3.png", caption: "Figure 3. Other" },
    { url: "https://cdn.example.com/f4.png", caption: "Figure 4. Accuracy tiers." },
  ]);
  assert.match(out, /src="https:\/\/cdn\.example\.com\/f4\.png"/);
  assert.doesNotMatch(
    out,
    /<figure class="figure-full"><figcaption>Figure 4[\s\S]*<\/figure>(?!\s*<img)/,
  );
});

test("binds Word image paragraphs to the following figure caption", () => {
  const html = ensureManuscriptHtml(`
    <p><img src="https://cdn.example.com/f4.png" alt="" /></p>
    <p><em>Figure 4. Accuracy, cost and trade-off across free energy calculation tiers.</em></p>
    <p>Follow-up prose.</p>
  `);
  assert.match(html, /<figure class="figure-full">[\s\S]*<img[^>]+f4\.png/);
  assert.match(html, /Figure 4\. Accuracy/);
  assert.doesNotMatch(html, /<p>\s*<img/);
});

test("does not treat narrative “Table 1 compares…” lines as table captions", () => {
  const html = ensureManuscriptHtml(`
    <p>Table 1: Performance comparison of enhanced sampling methods.</p>
    <div class="nahda-table-wrap"><table><tr><td><p>A</p></td></tr></table></div>
    <p><strong>Table 1 </strong>compares the key performance characteristics of the major methods.</p>
  `);
  const wraps = html.match(/nahda-table-wrap/g) ?? [];
  assert.equal(wraps.length, 1);
  assert.match(html, /compares the key performance/);
  assert.match(
    html,
    /<p><strong>Table 1 <\/strong>compares the key performance/,
  );
});

test("normalizeMammothTables splits header rows from body rows", () => {
  const html = sanitizeManuscriptHtml(`
    <table>
      <thead>
        <tr><th>A</th><th>B</th></tr>
        <tr><th>1</th><th>2</th></tr>
      </thead>
    </table>
  `);
  assert.match(html, /<thead>[\s\S]*<th>A<\/th>/);
  assert.match(html, /<tbody>[\s\S]*<td>1<\/td>/);
  assert.doesNotMatch(html, /<tbody>[\s\S]*<th>1<\/th>/);
});

test("docx import keeps caption placeholders without embedding images", () => {
  const sanitized = sanitizeManuscriptHtml(`
    <p>1. Introduction</p>
    <p>Intro text.</p>
    <p><img src="data:," /></p>
    <p><em>Figure 1. Method framework.</em></p>
    <p>More text.</p>
  `);
  const { body } = sliceImportedDocxBody(sanitized);
  assert.equal((body.match(/<img\b/gi) ?? []).length, 0);
  assert.match(body, /Figure 1\. Method framework/);
  assert.match(
    body,
    /<figure class="figure-full"><figcaption>[\s\S]*Figure 1/,
  );
});

test("import undruggable docx: placeholders, tables, no duplicate images", async () => {
  let buf: Buffer;
  try {
    buf = readFileSync(UNDRUGGABLE_DOCX);
  } catch {
    return;
  }
  const converted = await mammoth.convertToHtml(
    { buffer: buf },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        await image.read();
        return { src: "data:," };
      }),
    },
  );
  const sanitized = sanitizeManuscriptHtml(converted.value || "");
  const { body } = sliceImportedDocxBody(sanitized);
  const imgs = body.match(/<img\b/gi) ?? [];
  const placeholders =
    body.match(
      /<figure class="figure-full"><figcaption>[^<]*Figure\s+\d+/gi,
    ) ?? [];
  const tables = body.match(/nahda-table-wrap/gi) ?? [];
  assert.equal(imgs.length, 0);
  assert.ok(placeholders.length >= 6);
  assert.equal(tables.length, 2);
  assert.match(body, /Figure 4\./);
  assert.match(body, /Figure 5/);
  assert.match(body, /Figure 6/);
  assert.match(body, /Table 2/);
  assert.ok(htmlToPlainText(body).length > 5000);
});