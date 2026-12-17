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
  const [retryFileId, setRetryFileId] = useState<number | null>(null);
  const [retryAction, setRetryAction] = useState<"check" | "retry" | null>(null);

  async function analyzeFile(fileId: number) {
    try {
      setStatus("Analyzing document...");
      const response = await fetch("/api/files/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId }),
      });
      let result: unknown;
      try {
        result = await response.json();
      } catch (error) {
        const retryable =
          response.status >= 500 || error instanceof TypeError;
        setRetryFileId(retryable ? fileId : null);
        setRetryAction(retryable ? "retry" : null);
        setStatus(
          retryable
            ? "Connection failed during analysis. Retry the analysis."
            : "Analysis returned an invalid response. Please upload the document again.",
        );
        return;
      }

      if (response.status === 202) {
        setRetryFileId(fileId);
        setRetryAction("check");
        setStatus("Analysis is in progress. Check again in a moment.");
        return;
      }

      if (response.status === 429) {
        setRetryFileId(null);
        setRetryAction(null);
        setStatus("Analysis limit reached. Wait for the rate limit to reset.");
        return;
      }

      if (!response.ok) {
        const error =
          typeof result === "object" &&
          result !== null &&
          "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "unknown error";
        const retryable =
          typeof result === "object" &&
          result !== null &&
          "retryable" in result &&
          result.retryable === true;
        setRetryFileId(retryable ? fileId : null);
        setRetryAction(retryable ? "retry" : null);
        setStatus(
          retryable
            ? `Temporary connection failure: ${error}`
            : `Analysis failed: ${error} Please upload the document again.`,
        );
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

      setRetryFileId(null);
      setRetryAction(null);

      if ("noText" in result && result.noText === true) {
        setStatus(
          "Uploaded. This document has no extractable text — skipped AI analysis.",
        );
      } else {
        setStatus(`Done. ${result.proposed} task(s) proposed.`);
      }
      router.refresh();
    } catch (error) {
      const retryable = error instanceof TypeError;
      setRetryFileId(retryable ? fileId : null);
      setRetryAction(retryable ? "retry" : null);
      setStatus(
        retryable
          ? "Connection failed during analysis. Retry the analysis."
          : error instanceof Error
            ? `${error.message} Please upload the document again.`
            : "Analysis failed. Please upload the document again.",
      );
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setIsUploading(true);
    setRetryFileId(null);
    setRetryAction(null);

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

      await analyzeFile(uploadResult.fileId);
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setIsUploading(false);
    }
  }

  async function handleRetry() {
    if (retryFileId === null) return;
    setIsUploading(true);
    try {
      await analyzeFile(retryFileId);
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
      {retryFileId !== null && (
        <button
          type="button"
          disabled={isUploading}
          onClick={handleRetry}
          className="w-fit rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {retryAction === "check" ? "Check analysis status" : "Retry analysis"}
        </button>
      )}
    </div>
  );
}
