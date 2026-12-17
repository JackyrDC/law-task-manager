// Runtime validation coverage for bounded, server-side document extraction.
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  extractDocumentTextFromBuffer,
  MAX_DOCUMENT_BYTES,
} from "../../utils/ai/extract-document-text";

describe("server document extraction limits", () => {
  it("rejects documents above the byte limit before parsing", async () => {
    const oversized = Buffer.alloc(MAX_DOCUMENT_BYTES + 1);

    await expect(
      extractDocumentTextFromBuffer(oversized, "application/pdf"),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("rejects unsupported document types", async () => {
    await expect(
      extractDocumentTextFromBuffer(Buffer.from("data"), "application/msword"),
    ).rejects.toMatchObject({ status: 415 });
  });

  it("rejects malformed PDF and DOCX files", async () => {
    await expect(
      extractDocumentTextFromBuffer(Buffer.from("not a PDF"), "application/pdf"),
    ).rejects.toMatchObject({ status: 422 });

    await expect(
      extractDocumentTextFromBuffer(
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});
