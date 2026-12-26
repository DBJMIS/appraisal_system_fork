import { NextResponse } from "next/server";
import { countUnreadFor, getNotificationRecipient, getNotificationsSupabaseAdmin } from "@/lib/notifications/route-context";

export async function GET() {
  const recipient = await getNotificationRecipient();
  if (!recipient) return NextResponse.json({ count: 0 });

  const supabase = getNotificationsSupabaseAdmin();
  if (!supabase) return NextResponse.json({ count: 0 });

  return NextResponse.json({ count: await countUnreadFor(supabase, recipient) });
}
