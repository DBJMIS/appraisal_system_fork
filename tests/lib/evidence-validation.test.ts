import { describe, expect, it } from "vitest";
import { EVIDENCE_MAX_SIZE_BYTES, safeEvidenceLink, validateEvidenceFile } from "@/lib/evidence-validation";

const bytes = (...v: number[]) => new Uint8Array([...v, ...new Array(16).fill(0x20)]);
const text = (s: string) => new TextEncoder().encode(s);

const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04);
const OLE = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50);

describe("validateEvidenceFile", () => {
  it.each([
    ["report.pdf", PDF, "application/pdf"],
    ["plan.DOCX", ZIP, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["old.doc", OLE, "application/msword"],
    ["sheet.xlsx", ZIP, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["old.xls", OLE, "application/vnd.ms-excel"],
    ["bundle.zip", ZIP, "application/zip"],
    ["photo.jpeg", JPEG, "image/jpeg"],
    ["shot.png", PNG, "image/png"],
    ["pic.webp", WEBP, "image/webp"],
    ["notes.txt", text("Quarterly notes\nline 2"), "text/plain"],
    ["data.csv", text("a,b\n1,2"), "text/csv"],
  ])("accepts %s and stores it as the server-chosen type", (name, content, mime) => {
    expect(validateEvidenceFile(name, content.length, content)).toEqual({ ok: true, contentType: mime });
  });

  it.each([
    ["page.html", text("<html></html>")],
    ["image.svg", text("<svg onload=alert(1)>")],
    ["script.js", text("alert(1)")],
    ["tool.exe", bytes(0x4d, 0x5a)],
    ["noextension", PDF],
  ])("rejects the disallowed type %s", (name, content) => {
    expect(validateEvidenceFile(name, content.length, content)).toEqual({ ok: false, error: "File type not allowed" });
  });

  it.each([
    ["renamed.pdf", text("<html><script>alert(1)</script></html>")],
    ["fake.png", PDF],
    ["fake.docx", PDF],
    ["page.txt", text("<!DOCTYPE html><html></html>")],
    ["markup.csv", text("  <script>alert(1)</script>")],
    ["binary.txt", new Uint8Array([0x41, 0x00, 0x42])],
  ])("rejects %s whose content does not match its extension", (name, content) => {
    expect(validateEvidenceFile(name, content.length, content)).toEqual({
      ok: false,
      error: "File content does not match its type",
    });
  });

  it("enforces the size limit", () => {
    expect(validateEvidenceFile("big.pdf", EVIDENCE_MAX_SIZE_BYTES + 1, PDF).ok).toBe(false);
    expect(validateEvidenceFile("empty.pdf", 0, new Uint8Array()).ok).toBe(false);
  });
});

describe("safeEvidenceLink", () => {
  it.each(["https://dbj.sharepoint.com/sites/x/doc.pdf", "http://intranet.dbj.test/report", "  https://a.b/c  "])(
    "accepts the web link %s",
    (url) => {
      expect(safeEvidenceLink(url)).toBe(url.trim());
    }
  );

  it.each([
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///C:/secret.txt",
    "//evil.example",
    "www.example.com",
    "",
    null,
    `https://a.b/${"x".repeat(2100)}`,
  ])("rejects %s", (url) => {
    expect(safeEvidenceLink(url as string | null)).toBeNull();
  });
});
