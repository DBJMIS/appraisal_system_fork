import { formatCheckInDate } from "@/lib/midyear-config";

/**
 * On-screen date: "25 Dec 2026".
 * Date-only values are calendar dates and do not shift with the time zone.
 * Timestamps use the viewer's local calendar day. Stored formats are unchanged.
 */
export function formatDisplayDate(value: string | Date | null | undefined): string {
  if (value == null || value === "") return "—";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "—";
    return formatCheckInDate(value.toISOString()) ?? "—";
  }
  return formatCheckInDate(value) ?? value;
}
