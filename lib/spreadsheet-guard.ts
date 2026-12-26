import * as XLSX from "xlsx";

/** Uploaded workbooks are untrusted. These limits bound parser work; they do not replace a maintained library. */
export const SPREADSHEET_MAX_BYTES = 5 * 1024 * 1024;
export const SPREADSHEET_MAX_SHEETS = 20;
export const SPREADSHEET_MAX_ROWS = 5000;

export class SpreadsheetRejected extends Error {}

function byteLength(data: ArrayBuffer | Buffer | Uint8Array): number {
  return data.byteLength;
}

/**
 * Read a workbook without formulas or HTML, and refuse files that exceed the size, sheet or row limits.
 * SheetJS 0.18.5 has no npm fix for prototype pollution or ReDoS; these checks are compensating controls only.
 */
export function readSpreadsheet(
  data: ArrayBuffer | Buffer | Uint8Array,
  opts: { type: "array" | "buffer"; cellDates?: boolean; cellStyles?: boolean }
): XLSX.WorkBook {
  if (byteLength(data) > SPREADSHEET_MAX_BYTES) {
    throw new SpreadsheetRejected("The spreadsheet is larger than 5 MB.");
  }
  const workbook = XLSX.read(data, {
    type: opts.type,
    cellDates: opts.cellDates ?? false,
    cellStyles: opts.cellStyles ?? false,
    cellFormula: false,
    cellHTML: false,
    sheetRows: SPREADSHEET_MAX_ROWS + 1,
  });
  if (workbook.SheetNames.length > SPREADSHEET_MAX_SHEETS) {
    throw new SpreadsheetRejected("The spreadsheet has too many sheets.");
  }
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    const ref = sheet?.["!ref"];
    if (!ref) continue;
    const range = XLSX.utils.decode_range(ref);
    if (range.e.r + 1 > SPREADSHEET_MAX_ROWS) {
      throw new SpreadsheetRejected("The spreadsheet has too many rows.");
    }
  }
  return workbook;
}
