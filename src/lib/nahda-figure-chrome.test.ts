import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isLocalImageFile,
  suggestFigureDownloadName,
} from "@/lib/nahda-figure-chrome";

test("suggestFigureDownloadName uses caption number and URL extension", () => {
  assert.equal(
    suggestFigureDownloadName(
      "Figure 3. Workflow overview",
      "https://res.cloudinary.com/x/image/upload/v1/ms/fig.webp",
    ),
    "figure-3.webp",
  );
  assert.equal(
    suggestFigureDownloadName("Overview", "https://example.com/a/file.JPEG"),
    "figure.jpg",
  );
});

test("isLocalImageFile accepts common extensions when MIME is empty", () => {
  assert.equal(
    isLocalImageFile({ name: "fig4.PNG", type: "" } as File),
    true,
  );
  assert.equal(
    isLocalImageFile({ name: "notes.pdf", type: "application/pdf" } as File),
    false,
  );
});