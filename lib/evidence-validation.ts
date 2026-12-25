/**
 * Workplan evidence validation. The browser-declared MIME type is not trusted: the extension selects
 * the allowed type, the file's leading bytes must match it, and storage uses the server-chosen type.
 */

export const EVIDENCE_MAX_SIZE_BYTES = 20 * 1024 * 1024;
export const EVIDENCE_LINK_MAX_LENGTH = 2048;

type Signature = (bytes: Uint8Array) => boolean;

const startsWith = (...sig: number[]): Signature => (b) => sig.every((v, i) => b[i] === v);
const PDF = startsWith(0x25, 0x50, 0x44, 0x46); // %PDF
const ZIP = startsWith(0x50, 0x4b, 0x03, 0x04); // PK.. (zip, docx, xlsx)
const OLE = startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1); // legacy doc / xls
const PNG = startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = startsWith(0xff, 0xd8, 0xff);
const GIF = startsWith(0x47, 0x49, 0x46, 0x38); // GIF8
const WEBP: Signature = (b) =>
  startsWith(0x52, 0x49, 0x46, 0x46)(b) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
/** Plain text: no NUL bytes and not markup a browser would render as a page. */
const PLAIN_TEXT: Signature = (b) => {
  const head = b.subarray(0, 4096);
  if (head.includes(0)) return false;
  const text = new TextDecoder("utf-8", { fatal: false }).decode(head).trimStart().toLowerCase();
  return !/^(<!doctype|<html|<script|<svg|<\?xml)/.test(text);
};

const TYPES: Record<string, { mime: string; signature: Signature }> = {
  pdf: { mime: "application/pdf", signature: PDF },
  doc: { mime: "application/msword", signature: OLE },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", signature: ZIP },
  xls: { mime: "application/vnd.ms-excel", signature: OLE },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", signature: ZIP },
  zip: { mime: "application/zip", signature: ZIP },
  jpg: { mime: "image/jpeg", signature: JPEG },
  jpeg: { mime: "image/jpeg", signature: JPEG },
  png: { mime: "image/png", signature: PNG },
  gif: { mime: "image/gif", signature: GIF },
  webp: { mime: "image/webp", signature: WEBP },
  txt: { mime: "text/plain", signature: PLAIN_TEXT },
  csv: { mime: "text/csv", signature: PLAIN_TEXT },
};

export const EVIDENCE_ALLOWED_EXTENSIONS = Object.keys(TYPES);

export type EvidenceFileCheck = { ok: true; contentType: string } | { ok: false; error: string };

export function validateEvidenceFile(fileName: string, size: number, bytes: Uint8Array): EvidenceFileCheck {
  if (size <= 0) return { ok: false, error: "File is required for FILE evidence" };
  if (size > EVIDENCE_MAX_SIZE_BYTES) return { ok: false, error: "File size must be 20MB or less" };
  const ext = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase() ?? "";
  const type = TYPES[ext];
  if (!type) return { ok: false, error: "File type not allowed" };
  if (!type.signature(bytes)) return { ok: false, error: "File content does not match its type" };
  return { ok: true, contentType: type.mime };
}

/** Returns the trimmed URL when it is an absolute http(s) link, otherwise null. */
export function safeEvidenceLink(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value || value.length > EVIDENCE_LINK_MAX_LENGTH) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return value;
  } catch {
    return null;
  }
}
