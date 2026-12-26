import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { loadCycleReadiness } from "@/lib/cycle-readiness-load";

/** GET: whether a draft cycle can be opened, and what HR should check first. Read-only. */
export async function GET(_req: Request, { params }: { params: Promise<{ cycleId: string }> }) {
  const user = await getCurrentUser();
  if (!user?.roles?.length) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!user.roles.some((r) => r === "hr" || r === "admin")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { cycleId } = await params;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
  try {
    const readiness = await loadCycleReadiness(createClient(url, key), cycleId);
    if (!readiness) return NextResponse.json({ error: "Cycle not found" }, { status: 404 });
    return NextResponse.json(readiness);
  } catch (err) {
    console.error("[cycles/readiness]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The cycle could not be checked. Nothing was changed." }, { status: 500 });
  }
}
