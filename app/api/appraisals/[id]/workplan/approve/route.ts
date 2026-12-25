import { NextResponse } from "next/server";

/**
 * Retired. It called approve_workplan(), which moved the appraisal to IN_PROGRESS on the supervisor's approval
 * alone, without the employee's approval, the timeline or the audit trail. Workplan approval is
 * POST /api/appraisals/[id]/approve (both parties, same plan).
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "This approval route has been retired. Use the Approve button on the appraisal, which records both approvals.",
      code: "ENDPOINT_RETIRED",
    },
    { status: 410 }
  );
}
