import { NextResponse } from "next/server";
import { getNotificationRecipient, getNotificationsSupabaseAdmin, markReadFor } from "@/lib/notifications/route-context";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const recipient = await getNotificationRecipient();
  if (!recipient) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const supabase = getNotificationsSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
  }

  const error = await markReadFor(supabase, recipient, id);
  if (error) return NextResponse.json({ error: "Could not update notification" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
