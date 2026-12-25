import { NextResponse } from "next/server";

/**
 * Retired. It called reject_workplan(), which writes a status the database no longer accepts. Returning a workplan
 * is POST /api/appraisals/[id]/request-changes.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "This route has been retired. Use Request Changes on the appraisal to return the workplan.",
      code: "ENDPOINT_RETIRED",
    },
    { status: 410 }
  );
}
