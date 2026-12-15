"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { extractDocumentText } from "@/utils/ai/parse-document";

type UploadFormProps = {
  caseId: number;
};

export function UploadForm({ caseId }: UploadFormProps) {
  const router = useRouter();
  const [status, setStatus] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setIsUploading(true);

    try {
      setStatus("Extracting text...");
      const text = await extractDocumentText(file);
      const hasText = text.length >= 200;

      setStatus("Uploading file...");
      const uploadData = new FormData();
      uploadData.set("caseId", String(caseId));
      uploadData.set("extractedChars", String(text.length));
      uploadData.set("file", file);
      const uploadResponse = await fetch("/api/files/upload", {
        method: "POST",
        body: uploadData,
      });
      const uploadResult: unknown = await uploadResponse.json();

      if (!uploadResponse.ok) {
        const error =
          typeof uploadResult === "object" &&
          uploadResult !== null &&
          "error" in uploadResult &&
          typeof uploadResult.error === "string"
            ? uploadResult.error
            : "unknown error";
        setStatus(`Upload failed: ${error}`);
        return;
      }

      if (
        typeof uploadResult !== "object" ||
        uploadResult === null ||
        !("fileId" in uploadResult) ||
        typeof uploadResult.fileId !== "number"
      ) {
        throw new Error("Upload response did not contain a file ID.");
      }
      const fileId = uploadResult.fileId;

      if (!hasText) {
        setStatus(
          "Uploaded. This document has no extractable text — skipped AI analysis.",
        );
        router.refresh();
        return;
      }

      setStatus("Analyzing document...");
      const response = await fetch("/api/files/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId, text }),
      });
      const result = await response.json();

      if (!response.ok) {
        setStatus(`Analysis failed: ${result.error ?? "unknown error"}`);
        return;
      }

      setStatus(`Done. ${result.proposed} task(s) proposed.`);
      router.refresh();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-black/[.08] bg-white p-5 dark:border-white/[.145] dark:bg-zinc-950">
      <label className="text-sm font-medium text-black dark:text-zinc-50">
        Upload a document
      </label>
      <input
        type="file"
        accept=".pdf,.doc,.docx"
        disabled={isUploading}
        onChange={handleFileChange}
        className="text-sm text-zinc-700 dark:text-zinc-300"
      />
      {status && (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">{status}</p>
      )}
    </div>
  );
}
