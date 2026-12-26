import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { CycleOpenRefused, openCycle } from "@/lib/appraisal-service";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ cycleId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user?.roles?.length) {
      return NextResponse.json(
        { error: "Unauthorized", code: "UNAUTHORIZED" },
        { status: 401 }
      );
    }
    const isHrAdmin = user.roles.some((r) => r === "hr" || r === "admin");
    if (!isHrAdmin) {
      return NextResponse.json(
        { error: "Forbidden", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const { cycleId } = await params;
    if (!cycleId) {
      return NextResponse.json(
        { error: "cycleId is required", code: "VALIDATION_ERROR" },
        { status: 400 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as { acknowledgeWarnings?: unknown };
    const result = await openCycle(cycleId, { acknowledgeWarnings: body.acknowledgeWarnings === true });

    return NextResponse.json({
      data: result,
      meta: { cycleId },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Open cycle failed";
    if (err instanceof CycleOpenRefused) {
      return NextResponse.json({ error: message, code: "NOT_READY" }, { status: 409 });
    }
    return NextResponse.json(
      { error: message, code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
