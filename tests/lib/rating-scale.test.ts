import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { RATING_LABELS, RATING_LEGEND } from "@/lib/rating-scale";
import { RATING_FACTORS } from "@/lib/summary-calc";

const migration = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/0054_rating_scale_1_to_10.sql"), "utf8");
const rows = [...migration.matchAll(/\(gen_random_uuid\(\), '(\d+)',\s*([\d.]+), '([^']+)'/g)].map((m) => ({
  code: Number(m[1]),
  factor: Number(m[2]),
  label: m[3],
}));

describe("competency rating scale (rating_scale, migration 0054)", () => {
  it("the defined scale has ten codes", () => {
    expect(rows.map((r) => r.code)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("every label shown in the application is the defined label", () => {
    for (const r of rows) expect(RATING_LABELS[r.code], String(r.code)).toBe(r.label);
  });

  it("the scoring engine uses the defined factor for every code", () => {
    for (const r of rows) expect(RATING_FACTORS[String(r.code)], String(r.code)).toBe(r.factor);
  });

  it("the legend groups only codes that share a label and covers every code once", () => {
    expect(RATING_LEGEND.map((b) => `${b.range} ${b.label}`)).toEqual([
      "1–2 Far below",
      "3–4 Below",
      "5 Approaching",
      "6 Meets",
      "7 Meets well",
      "8 Exceeds",
      "9 Highly exceeds",
      "10 Exceptional",
    ]);
    for (const band of RATING_LEGEND) {
      const [from, to = from] = band.range.split("–").map(Number);
      for (let code = from; code <= to; code++) {
        expect(RATING_LABELS[code].toLowerCase().startsWith(band.label.split(" ")[0].toLowerCase()), `${code}`).toBe(true);
      }
    }
  });

  it("no component keeps its own copy of the legend", () => {
    for (const file of ["components/appraisal/CompetencyAssessmentGrid.tsx", "components/appraisal/RatingPillGroup.tsx"]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(/range: "\d–\d+"/);
      expect(source, file).toContain("RATING_LEGEND");
    }
  });

  it("the PDF legend states the same bands", () => {
    const template = fs.readFileSync(path.join(process.cwd(), "lib/pdf/appraisal-template.html"), "utf8");
    expect(template).toContain(
      "Rating Scale: 10=Exceptional · 9=Highly exceeds · 8=Exceeds · 7=Meets well · 6=Meets · 5=Approaching · 3-4=Below · 1-2=Far below"
    );
  });
});
