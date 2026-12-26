import { NextResponse } from "next/server";
import { getNotificationRecipient, getNotificationsSupabaseAdmin, listNotificationsFor } from "@/lib/notifications/route-context";

export async function GET(req: Request) {
  const recipient = await getNotificationRecipient();
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = getNotificationsSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
  }

  const { searchParams } = new URL(req.url);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10) || 20));

  const { data, error } = await listNotificationsFor(supabase, recipient, limit);
  if (error) {
    return NextResponse.json({ error: "Could not load notifications" }, { status: 500 });
  }

  return NextResponse.json({ notifications: data });
}
