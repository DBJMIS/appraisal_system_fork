import { NextResponse } from "next/server";
import { getNotificationRecipient, getNotificationsSupabaseAdmin, markReadFor } from "@/lib/notifications/route-context";

export async function POST() {
  const recipient = await getNotificationRecipient();
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = getNotificationsSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
  }

  const error = await markReadFor(supabase, recipient, null);
  if (error) return NextResponse.json({ error: "Could not update notifications" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
