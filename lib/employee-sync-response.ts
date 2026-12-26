import { NextResponse } from "next/server";
import type { EmployeeSyncOutcome } from "@/lib/employee-sync";

/** HTTP response for a sync run, shared by the manual and scheduled routes. */
export function employeeSyncResponse(outcome: EmployeeSyncOutcome): NextResponse {
  if (outcome.kind === "busy") {
    return NextResponse.json(
      { error: "An employee synchronisation is already running. Try again when it finishes.", code: "RUN_IN_PROGRESS" },
      { status: 409 }
    );
  }
  if (outcome.kind === "failed") {
    return NextResponse.json({ error: outcome.error, code: "SYNC_FAILED" }, { status: 500 });
  }
  return NextResponse.json(outcome.summary);
}
