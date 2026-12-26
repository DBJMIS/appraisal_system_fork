import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { readSpreadsheet, SpreadsheetRejected, SPREADSHEET_MAX_BYTES } from "@/lib/spreadsheet-guard";

function workbookBytes(): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Objective"], ["Deliver the plan"]]), "Workplan");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("spreadsheet guard", () => {
  it("reads a normal workbook", () => {
    const wb = readSpreadsheet(workbookBytes(), { type: "buffer", cellDates: true });
    expect(wb.SheetNames).toEqual(["Workplan"]);
  });

  it("refuses a file larger than the upload limit", () => {
    const big = Buffer.alloc(SPREADSHEET_MAX_BYTES + 1);
    expect(() => readSpreadsheet(big, { type: "buffer" })).toThrow(SpreadsheetRejected);
  });
});
