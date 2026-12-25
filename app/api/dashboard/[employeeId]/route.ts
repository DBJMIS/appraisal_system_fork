import { NextResponse } from "next/server";

/**
 * Retired: returned any employee's dashboard data to any manager/GM without a reporting-line check,
 * and had no UI callers. Dashboard data is served by the scoped dashboard routes.
 */
export async function GET() {
  return NextResponse.json({ error: "This endpoint has been retired", code: "GONE" }, { status: 410 });
}
