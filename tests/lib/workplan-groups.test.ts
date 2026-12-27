import { describe, expect, it } from "vitest";
import { groupWorkplanRows } from "@/lib/workplan-groups";

describe("groupWorkplanRows", () => {
  it("groups by divisional objective and keeps created order inside each group", () => {
    const rows = [
      { id: "1", divisional: { id: "d-b", title: "Budget" }, corporate: { title: "Finance" } },
      { id: "2", divisional: null, corporate: null },
      { id: "3", divisional: { id: "d-a", title: "Clients" }, corporate: { title: "Service" } },
      { id: "4", divisional: { id: "d-b", title: "Budget" }, corporate: { title: "Finance" } },
    ];
    const groups = groupWorkplanRows(rows);
    expect(groups.map((g) => g.title)).toEqual(["Budget", "Clients", "Not linked to an objective"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["1", "4"]);
    expect(groups[1].supports).toBe("Service");
    expect(groups[2].rows.map((r) => r.id)).toEqual(["2"]);
  });

  it("keeps a fully linked plan in divisional groups", () => {
    const groups = groupWorkplanRows([
      { id: "1", divisional: { id: "d-a", title: "Clients" }, corporate: { title: "Service" } },
      { id: "2", divisional: { id: "d-a", title: "Clients" }, corporate: { title: "Service" } },
    ]);
    expect(groups.map((g) => g.title)).toEqual(["Clients"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["1", "2"]);
  });

  it("puts every unlinked row under Not linked to an objective", () => {
    const groups = groupWorkplanRows([
      { id: "1", divisional: null },
      { id: "2", divisional: null },
    ]);
    expect(groups).toEqual([
      {
        key: "unlinked",
        title: "Not linked to an objective",
        supports: null,
        rows: [
          { id: "1", divisional: null },
          { id: "2", divisional: null },
        ],
      },
    ]);
  });

  it("treats a row with no divisional id as unlinked even when text is present", () => {
    const groups = groupWorkplanRows([{ id: "1", divisional: null, division_objective: "Typed text" } as { id: string; divisional: null; division_objective: string }]);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("Not linked to an objective");
  });
});
