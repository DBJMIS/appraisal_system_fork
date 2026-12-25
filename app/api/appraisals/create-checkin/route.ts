import { NextResponse } from "next/server";

/**
 * Retired: let any signed-in user create a check-in for any employee and had no UI callers.
 * Check-ins are created through /api/appraisals/[id]/checkins, which enforces appraisal access.
 */
export async function POST() {
  return NextResponse.json({ error: "This endpoint has been retired", code: "GONE" }, { status: 410 });
}
