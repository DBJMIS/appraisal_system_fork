/** Display-only grouping. Does not change stored order, save payloads, or export order. */

export interface WorkplanGroupable {
  divisional?: { id: string; title: string } | null;
  corporate?: { title: string } | null;
}

export interface WorkplanDisplayGroup<T> {
  key: string;
  title: string;
  supports: string | null;
  rows: T[];
}

export function groupWorkplanRows<T extends WorkplanGroupable>(items: readonly T[]): WorkplanDisplayGroup<T>[] {
  const groups: WorkplanDisplayGroup<T>[] = [];
  const indexById = new Map<string, number>();
  const unlinked: T[] = [];

  for (const row of items) {
    const id = row.divisional?.id;
    if (!id) {
      unlinked.push(row);
      continue;
    }
    const existing = indexById.get(id);
    if (existing == null) {
      indexById.set(id, groups.length);
      groups.push({
        key: id,
        title: row.divisional?.title?.trim() || "Divisional objective",
        supports: row.corporate?.title?.trim() || null,
        rows: [row],
      });
    } else {
      groups[existing].rows.push(row);
    }
  }

  if (unlinked.length > 0) {
    groups.push({
      key: "unlinked",
      title: "Not linked to an objective",
      supports: null,
      rows: unlinked,
    });
  }

  return groups;
}
