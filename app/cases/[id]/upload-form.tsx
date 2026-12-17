"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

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
      setStatus("Uploading file...");
      const uploadData = new FormData();
      uploadData.set("caseId", String(caseId));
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

      setStatus("Analyzing document...");
      const response = await fetch("/api/files/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId }),
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        const error =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "unknown error";
        setStatus(`Analysis failed: ${error}`);
        return;
      }

      if (
        typeof result !== "object" ||
        result === null ||
        !("proposed" in result) ||
        typeof result.proposed !== "number"
      ) {
        throw new Error("Analysis response did not contain a proposal count.");
      }

      if ("noText" in result && result.noText === true) {
        setStatus(
          "Uploaded. This document has no extractable text — skipped AI analysis.",
        );
      } else {
        setStatus(`Done. ${result.proposed} task(s) proposed.`);
      }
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
        accept=".pdf,.docx"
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
