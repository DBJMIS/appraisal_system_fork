import fs from "node:fs";
import path from "node:path";

/**
 * Batch 5 scoring test matrix (docs/scoring-specification.md, "Test matrix"). Each case records its inputs and the
 * hand-calculated expected values next to what the system produced. With SCORING_MATRIX_REPORT=<dir> set, the
 * records are written to <dir>/<file>.json for the specification's results table.
 */
export interface MatrixRecord {
  id: string;
  title: string;
  inputs: unknown;
  expected: unknown;
  actual: unknown;
}

export function matrixRecorder(file: string) {
  const records: MatrixRecord[] = [];
  return {
    record(r: MatrixRecord) {
      records.push(JSON.parse(JSON.stringify(r)) as MatrixRecord);
    },
    flush() {
      const dir = process.env.SCORING_MATRIX_REPORT;
      if (!dir) return;
      fs.mkdirSync(dir, { recursive: true });
      records.sort((a, b) => a.id.localeCompare(b.id));
      fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify(records, null, 2));
    },
  };
}
