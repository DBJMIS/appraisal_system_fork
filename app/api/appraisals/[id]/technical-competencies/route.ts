import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import {
  decideAppraisalAction,
  loadAppraisalForAction,
  type AppraisalAction,
  type AppraisalRelation,
} from "@/lib/appraisal-access";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase URL and service role key required");
  }
  return createClient(url, key);
}

type RouteContext = { params: Promise<{ id: string }> };

type StoredCompetency = {
  id: string;
  name: string | null;
  required_level: string | null;
  weight: number | string | null;
  self_rating: string | null;
  self_comments: string | null;
  manager_rating: string | null;
  manager_comments: string | null;
};

/** Field groups and the action that owns each (lib/appraisal-access.ts decides who and when). */
const FIELD_GROUPS: { fields: (keyof StoredCompetency)[]; action: AppraisalAction; label: string }[] = [
  { fields: ["name", "required_level", "weight"], action: "edit_plan", label: "competency structure" },
  { fields: ["self_rating", "self_comments"], action: "edit_employee_inputs", label: "self rating" },
  { fields: ["manager_rating", "manager_comments"], action: "edit_manager_inputs", label: "supervisor rating" },
];

function text(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s === "" ? null : s;
}

function sameValue(field: keyof StoredCompetency, a: unknown, b: unknown): boolean {
  if (field === "weight") return Math.abs((Number(a) || 0) - (Number(b) || 0)) < 1e-6;
  return text(a) === text(b);
}

function refusal(relation: AppraisalRelation, status: string, action: AppraisalAction, label: string) {
  const d = decideAppraisalAction(action, relation, status);
  if (d.allowed) return null;
  const error = d.code === "FORBIDDEN" ? `You are not allowed to change the ${label}.` : `The ${label} cannot be changed at this stage. ${d.error}`;
  return NextResponse.json({ error, code: d.code === "FORBIDDEN" ? "FORBIDDEN" : "FIELD_LOCKED" }, { status: d.status });
}

async function ratingCodes(supabase: SupabaseClient): Promise<Set<string> | null> {
  const { data, error } = await supabase.from("rating_scale").select("code");
  if (error) return null;
  return new Set(((data ?? []) as { code: unknown }[]).map((r) => String(r.code)));
}

function invalidWeight(value: unknown): boolean {
  const n = Number(value);
  return !Number.isFinite(n) || n < 0 || n > 100;
}

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;

    const { data, error } = await supabase
      .from("appraisal_technical_competencies")
      .select("*")
      .eq("appraisal_id", appraisalId)
      .order("display_order");

    if (error) {
      return NextResponse.json({ error: "Could not load technical competencies" }, { status: 500 });
    }

    return NextResponse.json({ competencies: data ?? [] });
  } catch (err) {
    console.error("GET technical-competencies error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/** Adds a competency. Planning only (Draft). */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_plan");
    if (!loaded.ok) return loaded.response;

    const body = await req.json().catch(() => ({}));
    const name = text(body?.name);
    const requiredLevel = text(body?.required_level);
    if (!name || !requiredLevel) {
      return NextResponse.json({ error: "Name and required level are required", code: "VALIDATION_FAILED" }, { status: 422 });
    }
    if (body?.weight !== undefined && body?.weight !== null && invalidWeight(body.weight)) {
      return NextResponse.json({ error: "Weights must be between 0 and 100.", code: "VALIDATION_FAILED" }, { status: 422 });
    }

    const insertPayload: Record<string, unknown> = {
      appraisal_id: appraisalId,
      name,
      required_level: requiredLevel,
      display_order: Number.isFinite(Number(body?.display_order)) ? Number(body.display_order) : 0,
    };
    if (body?.weight !== undefined && body?.weight !== null) insertPayload.weight = Number(body.weight);

    const { data, error } = await supabase
      .from("appraisal_technical_competencies")
      .insert(insertPayload)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: "Could not add the competency" }, { status: 500 });
    }

    return NextResponse.json({ competency: data });
  } catch (err) {
    console.error("POST technical-competencies error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/**
 * Saves competency rows. Only fields that differ from the stored row count as changes; each change must be allowed
 * for the caller at the current stage, and every check runs before anything is written.
 */
export async function PUT(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "view");
    if (!loaded.ok) return loaded.response;
    const { appraisal, relation } = loaded;
    const status = String(appraisal.status ?? "").toUpperCase();

    const body = await req.json().catch(() => ({}));
    const competencies = body?.competencies;
    if (!Array.isArray(competencies)) {
      return NextResponse.json({ error: "Invalid data", code: "VALIDATION_FAILED" }, { status: 400 });
    }

    const { data: storedRows, error: storedErr } = await supabase
      .from("appraisal_technical_competencies")
      .select("id, name, required_level, weight, self_rating, self_comments, manager_rating, manager_comments")
      .eq("appraisal_id", appraisalId);
    if (storedErr) return NextResponse.json({ error: "Could not load technical competencies" }, { status: 500 });
    const stored = new Map(((storedRows ?? []) as StoredCompetency[]).map((r) => [String(r.id), r]));

    let codes: Set<string> | null | undefined;
    const planned: { id: string; values: Record<string, unknown> }[] = [];
    let weightChanged = false;

    for (const comp of competencies as Record<string, unknown>[]) {
      const id = String(comp?.id ?? "");
      const row = stored.get(id);
      if (!row) {
        return NextResponse.json(
          { error: "A competency in this save no longer exists. Refresh the page and try again.", code: "STALE_COMPETENCIES" },
          { status: 409 }
        );
      }
      const values: Record<string, unknown> = {};
      for (const group of FIELD_GROUPS) {
        for (const field of group.fields) {
          if (!(field in comp) || comp[field] === undefined) continue;
          if (sameValue(field, comp[field], row[field])) continue;
          const refused = refusal(relation, status, group.action, group.label);
          if (refused) return refused;
          if (field === "weight") {
            if (invalidWeight(comp.weight)) {
              return NextResponse.json({ error: "Weights must be between 0 and 100.", code: "VALIDATION_FAILED" }, { status: 422 });
            }
            values.weight = Number(comp.weight);
            weightChanged = true;
          } else if (field === "self_rating" || field === "manager_rating") {
            const value = text(comp[field]);
            if (value !== null) {
              if (codes === undefined) codes = await ratingCodes(supabase);
              if (codes === null) return NextResponse.json({ error: "Could not load the rating scale" }, { status: 500 });
              if (codes.size > 0 && !codes.has(value)) {
                return NextResponse.json({ error: `"${value}" is not a valid rating.`, code: "VALIDATION_FAILED" }, { status: 422 });
              }
            }
            values[field] = value;
          } else if (field === "name" || field === "required_level") {
            const value = text(comp[field]);
            if (!value) {
              return NextResponse.json({ error: "Name and required level are required", code: "VALIDATION_FAILED" }, { status: 422 });
            }
            values[field] = value;
          } else {
            values[field] = text(comp[field]);
          }
        }
      }
      if (Object.keys(values).length > 0) planned.push({ id, values });
    }

    if (weightChanged) {
      const after = new Map([...stored].map(([id, r]) => [id, Number(r.weight) || 0]));
      for (const p of planned) if (p.values.weight !== undefined) after.set(p.id, Number(p.values.weight));
      const total = [...after.values()].reduce((s, w) => s + w, 0);
      if (Math.abs(total - 100) >= 0.01) {
        return NextResponse.json(
          { error: `Technical competency weights must total 100% (currently ${Math.round(total * 100) / 100}%).`, code: "VALIDATION_FAILED" },
          { status: 422 }
        );
      }
    }

    for (const p of planned) {
      const { error } = await supabase
        .from("appraisal_technical_competencies")
        .update(p.values)
        .eq("id", p.id)
        .eq("appraisal_id", appraisalId);
      if (error) return NextResponse.json({ error: "Could not save technical competencies" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("PUT technical-competencies error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

/** Removes a competency. Planning only (Draft). */
export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const user = await getCurrentUser();
    const { id: appraisalId } = await context.params;
    const supabase = getSupabaseAdmin();

    const loaded = await loadAppraisalForAction(supabase, user, appraisalId, "edit_plan");
    if (!loaded.ok) return loaded.response;

    const { searchParams } = new URL(req.url);
    const competencyId = searchParams.get("competencyId");

    if (!competencyId) {
      return NextResponse.json({ error: "Competency ID required" }, { status: 400 });
    }

    const { error } = await supabase
      .from("appraisal_technical_competencies")
      .delete()
      .eq("id", competencyId)
      .eq("appraisal_id", appraisalId);

    if (error) {
      return NextResponse.json({ error: "Could not delete the competency" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE technical-competencies error:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
