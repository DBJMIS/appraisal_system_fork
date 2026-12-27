import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient as getSupabaseAdmin } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { canViewAppraisalReports } from "@/lib/reporting/access";
import { CreateMissingClient } from "./create-missing-client";

export default async function CreateMissingAppraisalsPage() {
  const user = await getCurrentUser();
  if (!user || !canViewAppraisalReports(user)) redirect("/dashboard");

  const supabase = getSupabaseAdmin();
  const { data: lastSync } = await supabase
    .from("employee_sync_log")
    .select("new_employee_ids, triggered_at")
    .eq("status", "completed")
    .order("triggered_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const employeeIds: string[] = Array.isArray(lastSync?.new_employee_ids) ? lastSync.new_employee_ids.map(String) : [];

  const [{ data: rows }, { data: cycle }] = await Promise.all([
    employeeIds.length > 0
      ? supabase.from("employees").select("employee_id, full_name, job_title, division_name").in("employee_id", employeeIds)
      : Promise.resolve({ data: [] as { employee_id: string; full_name: string | null; job_title: string | null; division_name: string | null }[] }),
    supabase.from("appraisal_cycles").select("name").eq("status", "open").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const byId = new Map((rows ?? []).map((r) => [String(r.employee_id), r]));
  const people = employeeIds.map((id) => {
    const r = byId.get(id);
    return {
      id,
      name: r?.full_name || id,
      detail: [r?.job_title, r?.division_name].filter(Boolean).join(" · "),
    };
  });

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-ds-page-title text-ds-text-primary">Create missing appraisals</h1>
      <p className="text-[13px] text-ds-text-secondary">
        Creates annual draft appraisals for employees flagged by the latest sync run.
      </p>
      <CreateMissingClient people={people} cycleName={cycle?.name ?? null} />
      <Link href="/admin/appraisals" className="inline-block text-[13px] text-ds-accent">
        ← Back to all appraisals
      </Link>
    </div>
  );
}
