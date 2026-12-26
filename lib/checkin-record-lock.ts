/** Completed and cancelled appraisals are historical records. Check-in writes must not change them. */
export const CHECKIN_FINAL_RECORD_MESSAGE =
  "A completed or cancelled appraisal cannot be changed by a check-in.";

export function checkInWriteBlockedByAppraisal(status: string | null | undefined): boolean {
  const current = String(status ?? "").toUpperCase();
  return current === "COMPLETE" || current === "CANCELLED";
}
