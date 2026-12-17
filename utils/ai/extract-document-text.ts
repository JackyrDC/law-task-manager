import "server-only";

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_TEXT_CHARS = 15_000;
export const MAX_DOCUMENT_PROCESSING_MS = 10_000;

const MAX_PDF_PAGES = 100;
const MAX_DOCX_ENTRIES = 512;
const MAX_DOCX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
const PDF_MIME_TYPE = "application/pdf";
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class DocumentProcessingError extends Error {
  constructor(
    message: string,
    readonly status: 413 | 415 | 422 | 504,
  ) {
    super(message);
    this.name = "DocumentProcessingError";
  }
}

function assertDocxArchiveIsBounded(buffer: Buffer): void {
  const endOfCentralDirectorySignature = 0x06054b50;
  const centralDirectorySignature = 0x02014b50;
  const searchStart = Math.max(0, buffer.length - 22 - 0xffff);
  let directoryOffset = -1;

  for (let offset = buffer.length - 22; offset >= searchStart; offset--) {
    if (
      buffer.readUInt32LE(offset) === endOfCentralDirectorySignature &&
      offset + 22 + buffer.readUInt16LE(offset + 20) === buffer.length
    ) {
      directoryOffset = offset;
      break;
    }
  }

  if (directoryOffset < 0) {
    throw new DocumentProcessingError("The DOCX file is malformed.", 422);
  }

  const entryCount = buffer.readUInt16LE(directoryOffset + 10);
  const directorySize = buffer.readUInt32LE(directoryOffset + 12);
  let entryOffset = buffer.readUInt32LE(directoryOffset + 16);
  const directoryEnd = entryOffset + directorySize;

  if (
    entryCount === 0xffff ||
    directorySize === 0xffffffff ||
    entryOffset === 0xffffffff ||
    entryCount === 0 ||
    entryCount > MAX_DOCX_ENTRIES ||
    directoryEnd > directoryOffset
  ) {
    throw new DocumentProcessingError("The DOCX file is malformed.", 422);
  }

  let uncompressedBytes = 0;
  let hasDocumentXml = false;

  for (let index = 0; index < entryCount; index++) {
    if (
      entryOffset + 46 > directoryEnd ||
      buffer.readUInt32LE(entryOffset) !== centralDirectorySignature
    ) {
      throw new DocumentProcessingError("The DOCX file is malformed.", 422);
    }

    const compressionMethod = buffer.readUInt16LE(entryOffset + 10);
    const compressedSize = buffer.readUInt32LE(entryOffset + 20);
    const uncompressedSize = buffer.readUInt32LE(entryOffset + 24);
    const fileNameLength = buffer.readUInt16LE(entryOffset + 28);
    const extraLength = buffer.readUInt16LE(entryOffset + 30);
    const commentLength = buffer.readUInt16LE(entryOffset + 32);
    const nextEntryOffset =
      entryOffset + 46 + fileNameLength + extraLength + commentLength;

    if (
      nextEntryOffset > directoryEnd ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      (compressionMethod !== 0 && compressionMethod !== 8)
    ) {
      throw new DocumentProcessingError("The DOCX file is malformed.", 422);
    }

    uncompressedBytes += uncompressedSize;
    if (uncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new DocumentProcessingError(
        "The uncompressed DOCX content exceeds the processing limit.",
        413,
      );
    }

    const fileName = buffer
      .subarray(entryOffset + 46, entryOffset + 46 + fileNameLength)
      .toString("utf8");
    hasDocumentXml ||= fileName === "word/document.xml";
    entryOffset = nextEntryOffset;
  }

  if (entryOffset !== directoryEnd || !hasDocumentXml) {
    throw new DocumentProcessingError("The DOCX file is malformed.", 422);
  }
}

function withProcessingTimeout<T>(
  operation: Promise<T>,
  onTimeout?: () => void,
): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout?.();
      reject(
        new DocumentProcessingError(
          "Document processing exceeded the time limit.",
          504,
        ),
      );
    }, MAX_DOCUMENT_PROCESSING_MS);
  });

  return Promise.race([operation, timeout]).finally(() => clearTimeout(timer));
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  const header = buffer.subarray(0, 1024).toString("latin1");
  if (!header.includes("%PDF-")) {
    throw new DocumentProcessingError("The PDF file is malformed.", 422);
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    stopAtErrors: true,
    useSystemFonts: false,
  });

  try {
    return await withProcessingTimeout(
      (async () => {
        const document = await loadingTask.promise;
        if (document.numPages > MAX_PDF_PAGES) {
          throw new DocumentProcessingError(
            "The PDF has too many pages to process.",
            413,
          );
        }

        let text = "";
        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
          const page = await document.getPage(pageNumber);
          const content = await page.getTextContent();
          for (const item of content.items) {
            if ("str" in item) {
              text += `${item.str.slice(0, MAX_DOCUMENT_TEXT_CHARS - text.length)} `;
              if (text.length >= MAX_DOCUMENT_TEXT_CHARS) {
                return text.slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
              }
            }
          }
          text += "\n";
        }

        return text.slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
      })(),
      () => void loadingTask.destroy(),
    );
  } catch (error) {
    if (error instanceof DocumentProcessingError) throw error;
    throw new DocumentProcessingError("The PDF file is malformed.", 422);
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  assertDocxArchiveIsBounded(buffer);

  try {
    const mammoth = await import("mammoth");
    const result = await withProcessingTimeout(
      mammoth.extractRawText({ buffer }),
    );
    return result.value.slice(0, MAX_DOCUMENT_TEXT_CHARS).trim();
  } catch (error) {
    if (error instanceof DocumentProcessingError) throw error;
    throw new DocumentProcessingError("The DOCX file is malformed.", 422);
  }
}

export async function extractDocumentTextFromBuffer(
  buffer: Buffer,
  mimeType: string,
): Promise<string> {
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) {
    throw new DocumentProcessingError(
      "The document exceeds the maximum allowed size.",
      413,
    );
  }

  if (mimeType === PDF_MIME_TYPE) {
    return extractPdfText(buffer);
  }
  if (mimeType === DOCX_MIME_TYPE) {
    return extractDocxText(buffer);
  }

  throw new DocumentProcessingError(
    "Only PDF and DOCX documents are supported.",
    415,
  );
}
