export async function extractPdfText(file: File): Promise<string> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  let text = "";
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    text += pageText + "\n";
  }

  return text.trim();
}

export async function extractWordText(file: File): Promise<string> {
  const mammothModule = await import("mammoth/mammoth.browser");
  const mammoth =
    "extractRawText" in mammothModule
      ? mammothModule
      : (mammothModule as { default: typeof mammothModule }).default;

  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value.trim();
}

export async function extractDocumentText(file: File): Promise<string> {
  if (file.type === "application/pdf") {
    return extractPdfText(file);
  }
  return extractWordText(file);
}
