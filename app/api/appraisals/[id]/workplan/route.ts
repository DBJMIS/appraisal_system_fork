import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { withRetry } from "@/lib/retry-transient";
import { parseWorkplanDateForDb } from "@/lib/workplan-excel-parse";
import { decideAppraisalAction, isReadOnlyRelation, loadAppraisalForAction, statusLabel } from "@/lib/appraisal-access";
import { changedPlanFields } from "@/lib/workplan-plan-fields";
import { calcKpiResult, kpiInputError, type MetricType } from "@/lib/metric-calc";
import { weightedContribution } from "@/lib/summary-calc";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase URL and service role key required");
  }
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

// GET /api/appraisals/[id]/workplan - Get workplan for appraisal
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const result = await withRetry(async () => {
      const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
      if (!loaded.ok) return loaded.response;
      const oversightOnly = isReadOnlyRelation(loaded.relation);

      // Get or create workplan - use select("*") for backward compatibility
      let { data: workplan, error: wpErr } = await supabase
        .from("workplans")
        .select("*")
        .eq("appraisal_id", appraisalId)
        .maybeSingle();

      // A missing workplan is created only while the appraisal is still in Draft. A read must not
      // insert a row on a later stage, including a completed appraisal.
      if (!workplan && (oversightOnly || loaded.appraisal.status !== "DRAFT")) {
        if (wpErr && wpErr.code !== "PGRST116") throw new Error(wpErr.message || "Failed to get workplan");
        return { workplan: null, items: [] };
      }

      // If no workplan found (not an error, just not exists), create one
      if (!workplan) {
        // Check if there was an actual error vs just not found
        if (wpErr && wpErr.code !== "PGRST116") {
          console.error("Get workplan error:", wpErr);
          throw new Error(wpErr.message || "Failed to get workplan");
        }

        // Create workplan
        const { data: newWp, error: createErr } = await supabase
          .from("workplans")
          .insert({ appraisal_id: appraisalId, status: "draft" })
          .select("*")
          .single();

        if (createErr || !newWp) {
          console.error("Create workplan error:", createErr);
          throw new Error(createErr?.message || "Failed to create workplan");
        }
        workplan = newWp;
      }

      // Ensure backward compatibility - add default values for new columns if not present
      const workplanWithDefaults = {
        ...workplan,
        locked_at: workplan.locked_at ?? null,
        submitted_at: workplan.submitted_at ?? null,
        rejection_reason: workplan.rejection_reason ?? null,
      };

      // Get workplan items
      const { data: rawItems, error: itemsErr } = await supabase
        .from("workplan_items")
        .select("*")
        .eq("workplan_id", workplan.id)
        .order("created_at", { ascending: true });

      if (itemsErr) {
        throw new Error(itemsErr.message);
      }

      const items = rawItems ?? [];
      const corpIds = [...new Set(items.map((i: { corporate_objective_id?: string }) => i.corporate_objective_id).filter(Boolean))] as string[];
      const divIds = [...new Set(items.map((i: { divisional_objective_id?: string }) => i.divisional_objective_id).filter(Boolean))] as string[];

      let corpMap: Record<string, { name: string; achieveit_id: string | null }> = {};
      let divMap: Record<string, { name: string; division: string | null; achieveit_id: string | null }> = {};
      if (corpIds.length > 0) {
        const { data: corpRows } = await supabase.from("corporate_objectives").select("id, name, achieveit_id").in("id", corpIds);
        corpMap = (corpRows ?? []).reduce((acc, r) => ({ ...acc, [r.id]: { name: r.name, achieveit_id: r.achieveit_id ?? null } }), {});
      }
      if (divIds.length > 0) {
        const { data: divRows } = await supabase.from("department_objectives").select("id, name, division, achieveit_id").in("id", divIds);
        divMap = (divRows ?? []).reduce((acc, r) => ({ ...acc, [r.id]: { name: r.name, division: r.division ?? null, achieveit_id: r.achieveit_id ?? null } }), {});
      }

      const enrichedItems = items.map((i: Record<string, unknown>) => {
        const out = { ...i };
        const corpId = i.corporate_objective_id as string | undefined;
        const divId = i.divisional_objective_id as string | undefined;
        if (corpId && corpMap[corpId]) {
          (out as Record<string, unknown>).corporate_title = corpMap[corpId].name;
          (out as Record<string, unknown>).corporate_external_id = corpMap[corpId].achieveit_id ?? "";
        }
        if (divId && divMap[divId]) {
          (out as Record<string, unknown>).divisional_title = divMap[divId].name;
          (out as Record<string, unknown>).divisional_external_id = divMap[divId].achieveit_id ?? "";
          (out as Record<string, unknown>).divisional_division = divMap[divId].division ?? undefined;
        }
        return out;
      });

      return { workplan: workplanWithDefaults, items: enrichedItems };
    });

    if (result instanceof NextResponse) return result;
    return NextResponse.json(result);
  } catch (err) {
    console.error("GET workplan error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Server error" },
      { status: 500 }
    );
  }
}

type SubmittedItem = {
  id: string;
  corporate_objective?: string;
  division_objective?: string;
  corporate_objective_id?: string | null;
  divisional_objective_id?: string | null;
  individual_objective?: string;
  task?: string;
  major_task?: string;
  output?: string;
  key_output?: string;
  performance_standard?: string;
  weight: number;
  actual_result?: string | number | null;
  points?: number | null;
  metric_type?: "NUMBER" | "DATE" | "PERCENT" | null;
  metric_target?: number | null;
  metric_deadline?: string | null;
  metric_actual_raw?: number | null;
  metric_completion_date?: string | null;
};

function optionalDate(value: unknown): string | null {
  return value != null && String(value).trim() !== "" ? parseWorkplanDateForDb(value) : null;
}

function planPayload(item: SubmittedItem) {
  const metricType = item.metric_type && ["NUMBER", "DATE", "PERCENT"].includes(item.metric_type) ? item.metric_type : "PERCENT";
  return {
    corporate_objective: item.corporate_objective ?? "",
    division_objective: item.division_objective ?? "",
    corporate_objective_id: item.corporate_objective_id ?? null,
    divisional_objective_id: item.divisional_objective_id ?? null,
    individual_objective: item.individual_objective ?? "",
    major_task: (item.major_task ?? item.task ?? "").trim(),
    key_output: (item.key_output ?? item.output ?? "").trim(),
    performance_standard: item.performance_standard ?? "",
    weight: Number(item.weight) || 0,
    metric_type: metricType,
    metric_target: item.metric_target != null ? Number(item.metric_target) : null,
    metric_deadline: optionalDate(item.metric_deadline),
  };
}

const PLAN_FIELD_ALIASES: Record<string, string[]> = { major_task: ["major_task", "task"], key_output: ["key_output", "output"] };

/** Plan fields the client actually sent, so an omitted field is never mistaken for a change. */
function submittedPlanFields(item: SubmittedItem): Record<string, unknown> {
  const sent = item as unknown as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(planPayload(item)).filter(([k]) => (PLAN_FIELD_ALIASES[k] ?? [k]).some((a) => sent[a] !== undefined))
  );
}

const optionalNumber = (value: unknown): number | null =>
  value != null && String(value).trim() !== "" ? Number(value) : null;

/**
 * The employee's result for one objective, derived on the server from the approved plan (type, target, deadline)
 * and the submitted figure or date; a client-computed percentage is never trusted. An objective whose plan has no
 * usable target or deadline keeps the directly entered percentage (0-100), as the form has always allowed.
 */
function resultPayload(item: SubmittedItem, stored: Record<string, unknown>) {
  const type = ((stored.metric_type as MetricType | null) ?? "PERCENT") as MetricType;
  const direct = optionalNumber(item.actual_result);
  let raw = optionalNumber(item.metric_actual_raw);
  if (type === "PERCENT" && raw == null) raw = direct;
  const dateSent = item.metric_completion_date != null && String(item.metric_completion_date).trim() !== "";
  const completionDate = optionalDate(item.metric_completion_date);
  if (dateSent && completionDate == null) return { error: "Enter a valid completion date." } as const;
  if ((raw != null && Number.isNaN(raw)) || (direct != null && Number.isNaN(direct))) {
    return { error: "Actual results must be numbers." } as const;
  }
  const kpi = {
    type,
    target: optionalNumber(stored.metric_target),
    deadline: stored.metric_deadline != null ? String(stored.metric_deadline) : null,
    raw,
    completionDate,
  };
  const invalid = kpiInputError(kpi);
  if (invalid) return { error: invalid } as const;

  let actual = calcKpiResult(kpi);
  const planIncomplete =
    (type === "NUMBER" && !(Number(kpi.target) > 0)) || (type === "DATE" && kpi.deadline == null);
  if (actual == null && planIncomplete && direct != null) {
    if (direct < 0 || direct > 100) return { error: "Actual results must be between 0 and 100." } as const;
    actual = direct;
  }
  const weight = Number(stored.weight) || 0;
  return {
    payload: {
      actual_result: actual,
      points: weightedContribution(weight, actual),
      metric_actual_raw: raw,
      metric_completion_date: completionDate,
    },
  } as const;
}

/**
 * POST /api/appraisals/[id]/workplan — save workplan rows. What may be written depends on the stage
 * (docs/workflow-control-matrix.md section 4):
 * - DRAFT: the employee or supervisor edits the plan (objectives, targets, deadlines, weights); results are not written.
 * - SELF_ASSESSMENT: the employee enters results on existing objectives; the plan itself is locked.
 * - Any other stage: nothing. Supervisor results go through PATCH /api/workplan-items/[id]/manager.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: appraisalId } = await context.params;
    const body = await req.json().catch(() => null);
    const { workplanId, items, idsToDelete } = (body ?? {}) as {
      workplanId: string;
      items: SubmittedItem[];
      idsToDelete: string[];
    };
    if (!workplanId || !Array.isArray(items ?? [])) {
      return NextResponse.json({ error: "workplanId and items are required", code: "VALIDATION_FAILED" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const { appraisal, relation } = loaded;
    const status = String(appraisal.status ?? "").toUpperCase();
    if (isReadOnlyRelation(relation)) {
      return NextResponse.json({ error: "You have read-only access to this appraisal.", code: "FORBIDDEN" }, { status: 403 });
    }
    const mode = status === "DRAFT" ? "edit_plan" : status === "SELF_ASSESSMENT" ? "edit_employee_inputs" : null;
    if (!mode) {
      return NextResponse.json(
        {
          error: `The workplan cannot be changed while the appraisal is in ${statusLabel(status)}.`,
          code: "WORKPLAN_LOCKED",
        },
        { status: 409 }
      );
    }
    const decision = decideAppraisalAction(mode, relation, status);
    if (!decision.allowed) {
      return NextResponse.json({ error: decision.error, code: decision.code }, { status: decision.status });
    }

    const { data: ownedWorkplan } = await supabase
      .from("workplans")
      .select("id")
      .eq("id", workplanId)
      .eq("appraisal_id", appraisalId)
      .maybeSingle();
    if (!ownedWorkplan) {
      return NextResponse.json({ error: "Workplan not found" }, { status: 404 });
    }

    const { data: storedRows, error: storedErr } = await supabase.from("workplan_items").select("*").eq("workplan_id", workplanId);
    if (storedErr) return NextResponse.json({ error: "Could not read the workplan. Please try again." }, { status: 500 });
    const stored = new Map(((storedRows ?? []) as Record<string, unknown>[]).map((r) => [String(r.id), r]));

    const submitted = items ?? [];
    const unknown = submitted.filter((i) => !String(i.id).startsWith("new-") && !stored.has(String(i.id)));
    if (unknown.length > 0) {
      return NextResponse.json(
        { error: "Some objectives no longer exist. Refresh the page and try again.", code: "STALE_WORKPLAN" },
        { status: 409 }
      );
    }

    if (mode === "edit_employee_inputs") {
      const added = submitted.some((i) => String(i.id).startsWith("new-"));
      const changed = submitted.flatMap((i) => changedPlanFields(stored.get(String(i.id))!, submittedPlanFields(i)));
      if (added || (idsToDelete?.length ?? 0) > 0 || changed.length > 0) {
        return NextResponse.json(
          {
            error:
              "The approved workplan is locked. Only your results can be entered during self-assessment; objectives, targets, deadlines and weights cannot change.",
            code: "FIELD_LOCKED",
            fields: [...new Set(changed)],
          },
          { status: 409 }
        );
      }
      for (const item of submitted) {
        const result = resultPayload(item, stored.get(String(item.id))!);
        if ("error" in result) return NextResponse.json({ error: result.error, code: "VALIDATION_FAILED" }, { status: 422 });
        const { error: upErr } = await supabase
          .from("workplan_items")
          .update(result.payload)
          .eq("id", item.id)
          .eq("workplan_id", workplanId);
        if (upErr) return NextResponse.json({ error: "Could not save your results. Please try again." }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    for (const item of submitted) {
      const weight = Number(item.weight);
      if (Number.isNaN(weight) || weight < 0 || weight > 100) {
        return NextResponse.json({ error: "Each objective weight must be between 0 and 100.", code: "VALIDATION_FAILED" }, { status: 422 });
      }
    }

    if (idsToDelete?.length > 0) {
      const { error: delErr } = await supabase
        .from("workplan_items")
        .delete()
        .eq("workplan_id", workplanId)
        .in("id", idsToDelete);
      if (delErr) {
        return NextResponse.json({ error: "Could not remove objectives. Please try again." }, { status: 500 });
      }
    }

    for (const item of submitted) {
      const payload = { workplan_id: workplanId, ...planPayload(item) };
      if (String(item.id).startsWith("new-")) {
        const { error: insErr } = await supabase.from("workplan_items").insert(payload);
        if (insErr) {
          return NextResponse.json({ error: "Could not add an objective. Please try again." }, { status: 500 });
        }
      } else {
        const { error: upErr } = await supabase
          .from("workplan_items")
          .update(payload)
          .eq("id", item.id)
          .eq("workplan_id", workplanId);
        if (upErr) {
          return NextResponse.json({ error: "Could not save the workplan. Please try again." }, { status: 500 });
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("POST workplan error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
