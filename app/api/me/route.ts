import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getCurrentUser } from "@/lib/auth";
import { userHeadsDepartment } from "@/lib/department-head";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/me
 * Returns the current app user (from NextAuth session + app_users).
 * Returns 401 if not signed in.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const supabase = createClient();
  const email = session.user.email;
  const employeeId = (session.user.employee_id as string | null | undefined) ?? null;
  const divisionId = (session.user.division_id as string | null | undefined) ?? null;

  // Roles/elevation from app_users only.
  const { data: appUser } = await supabase
    .from("app_users")
    .select("roles, role")
    .ilike("email", email)
    .eq("is_active", true)
    .maybeSingle();

  const current = await getCurrentUser();
  const headsDepartment = await userHeadsDepartment(current?.employee_id ?? employeeId);

  return NextResponse.json({
    email,
    name: session.user.name ?? null,
    employee_id: employeeId,
    division_id: divisionId,
    roles: Array.isArray(appUser?.roles) ? appUser.roles : [],
    role: typeof appUser?.role === "string" ? appUser.role : null,
    heads_department: headsDepartment,
  });
}
