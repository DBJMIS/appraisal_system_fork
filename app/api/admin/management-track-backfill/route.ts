import { NextResponse, type NextRequest } from "next/server";
import { requireHrOrAdmin } from "@/lib/route-guards";
import { createClient } from "@/lib/supabase/server";
import { loadManagementTrackBackfillPreview } from "@/lib/management-track-backfill";
import { ManagementTrackError, resolveManagementTrack } from "@/lib/management-track";

/**
 * GET /api/admin/management-track-backfill?cycleId=…&includeHrmis=true
 * HR only (track classification is an HR decision; admin alone is refused). Read-only preview of the management
 * track each pre-0082 appraisal would be frozen with, and which records need a decision. Writes nothing.
 * includeHrmis=true adds today's HRMIS answer as the weakest evidence (read-only Dataverse lookups).
 */
export async function GET(req: NextRequest) {
  const guard = await requireHrOrAdmin();
  if (!guard.ok) return guard.response;
  if (!guard.user.roles?.includes("hr")) {
    return NextResponse.json({ error: "Only HR can review management track classification.", code: "FORBIDDEN" }, { status: 403 });
  }

  const params = req.nextUrl.searchParams;
  const cycleId = params.get("cycleId")?.trim() || null;
  const includeHrmis = params.get("includeHrmis") === "true";
  try {
    const preview = await loadManagementTrackBackfillPreview(createClient(), {
      cycleId,
      hrmis: includeHrmis
        ? async (a) => {
            try {
              return await resolveManagementTrack(a);
            } catch (err) {
              if (err instanceof ManagementTrackError) return null;
              throw err;
            }
          }
        : undefined,
    });
    return NextResponse.json(preview);
  } catch (err) {
    console.error("[admin/management-track-backfill]", err instanceof Error ? err.message : "unknown");
    return NextResponse.json({ error: "The management track preview could not be completed." }, { status: 500 });
  }
}
