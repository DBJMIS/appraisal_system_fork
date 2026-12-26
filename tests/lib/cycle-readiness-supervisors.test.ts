import { describe, expect, it } from "vitest";
import { FakeSupabase } from "../helpers/fake-supabase";
import { loadCycleReadiness } from "@/lib/cycle-readiness-load";

describe("cycle readiness supervisor warning", () => {
  it("uses the latest successful sync warnings and names the employees", async () => {
    const db = new FakeSupabase({
      appraisal_cycles: [
        {
          id: "c-1",
          status: "draft",
          start_date: "2026-04-01",
          end_date: "2027-03-31",
          midyear_review_enabled: false,
          midyear_window_start: null,
          midyear_due_date: null,
        },
      ],
      evaluation_categories: [{ id: "cat-1", name: "Core", active: true }],
      evaluation_factors: [{ id: "f-1", category_id: "cat-1", name: "Integrity", active: true, weight: null }],
      employees: [{ employee_id: "e-1", full_name: "Ada Lovelace", is_active: true }],
      employee_sync_log: [
        {
          status: "completed_with_warnings",
          triggered_at: "2026-12-01T00:00:00.000Z",
          warnings: [{ code: "MISSING_SUPERVISOR", employee_id: "e-1", full_name: "Ada Lovelace" }],
        },
      ],
    });
    const readiness = await loadCycleReadiness(db as never, "c-1");
    expect(readiness?.ready).toBe(true);
    expect(readiness?.warnings.join(" ")).toMatch(/Ada Lovelace/);
    expect(readiness?.warnings.join(" ")).toMatch(/Assign a supervisor in HRMIS/);
  });
});
