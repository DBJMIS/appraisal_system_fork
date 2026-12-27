"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { ChevronLeft, Search } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/lib/display-date";

interface CycleDetail {
  id: string;
  label: string;
  cycle_year: string;
  is_active: boolean;
  corporate_count: number;
  divisional_count: number;
  created_at: string;
  uploaded_by_name: string;
}

interface ObjectiveRow {
  id: string;
  type: "CORPORATE" | "DIVISIONAL";
  external_id: string;
  title: string;
  division?: string;
  weight?: number;
  created_at: string;
}

export default function OperationalPlanCycleDetailPage({
  params,
}: {
  params: Promise<{ cycleId: string }>;
}) {
  const [cycleId, setCycleId] = useState<string | null>(null);
  const [cycle, setCycle] = useState<CycleDetail | null>(null);
  const [objectives, setObjectives] = useState<ObjectiveRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"All" | "Corporate" | "Divisional">("All");

  useEffect(() => {
    params.then((p) => setCycleId(p.cycleId));
  }, [params]);

  const load = useCallback(async () => {
    if (!cycleId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/operational-plan/${cycleId}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Failed to load cycle");
      }
      const data = await res.json();
      setCycle(data.cycle);
      setObjectives(data.objectives ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      setCycle(null);
      setObjectives([]);
    } finally {
      setLoading(false);
    }
  }, [cycleId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSetActive = async () => {
    if (!cycleId) return;
    const res = await fetch(`/api/operational-plan/cycles/${cycleId}/active`, { method: "PATCH" });
    if (res.ok) await load();
  };

  const filtered = useMemo(() => {
    return objectives.filter((obj) => {
      const matchSearch =
        !search ||
        obj.title.toLowerCase().includes(search.toLowerCase()) ||
        obj.external_id.toLowerCase().includes(search.toLowerCase()) ||
        obj.division?.toLowerCase().includes(search.toLowerCase());
      const matchType =
        filter === "All" ||
        (filter === "Corporate" && obj.type === "CORPORATE") ||
        (filter === "Divisional" && obj.type === "DIVISIONAL");
      return matchSearch && matchType;
    });
  }, [objectives, search, filter]);

  if (loading && !cycle) {
    return (
      <div className="w-full px-[28px] py-6">
        <p className="text-[13px] text-ds-text-secondary">Loading…</p>
      </div>
    );
  }

  if (error || !cycle) {
    return (
      <div className="w-full px-[28px] py-6">
        <p className="text-[13px] text-ds-error">{error ?? "Cycle not found"}</p>
        <Link
          href="/admin/operational-plan"
          className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-ds-text-secondary transition-colors hover:text-ds-text-primary"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Back to Operational Plan
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <Link
        href="/admin/operational-plan"
        className="inline-flex items-center gap-1.5 text-[13px] text-ds-text-secondary hover:text-ds-text-primary"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        Back to Operational Plan
      </Link>
      <PageHeader
        title={cycle.label}
        subtitle={`${cycle.cycle_year} · Uploaded ${formatDisplayDate(cycle.created_at)} by ${cycle.uploaded_by_name}`}
        action={cycle.is_active ? (
          <span className="inline-flex items-center rounded-ds-badge border border-ds-success-border bg-ds-success-subtle px-2 py-0.5 text-xs font-medium text-ds-success">
            Active
          </span>
        ) : (
          <Button type="button" onClick={handleSetActive}>Set as active cycle</Button>
        )}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-ds-panel border border-ds-border bg-white p-5">
          <p className="text-[13px] text-ds-text-secondary">Corporate objectives</p>
          <p className="mt-1 text-[26px] font-semibold tabular-nums text-ds-text-primary">{cycle.corporate_count}</p>
        </div>
        <div className="rounded-ds-panel border border-ds-border bg-white p-5">
          <p className="text-[13px] text-ds-text-secondary">Divisional objectives</p>
          <p className="mt-1 text-[26px] font-semibold tabular-nums text-ds-text-primary">{cycle.divisional_count}</p>
        </div>
      </div>

      <section className="rounded-ds-panel border border-ds-border bg-white">
        <div className="flex flex-col gap-3 border-b border-ds-border px-5 py-4">
          <div>
            <h2 className="text-ds-group text-ds-text-primary">Objectives</h2>
            <p className="mt-1 text-[13px] text-ds-text-secondary">All objectives imported from this plan</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ds-text-secondary" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search objectives"
                aria-label="Search objectives"
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {(["All", "Corporate", "Divisional"] as const).map((f) => (
                <Button
                  key={f}
                  type="button"
                  variant="outline"
                  aria-pressed={filter === f}
                  className={filter === f ? "border-ds-text-primary" : undefined}
                  size="sm"
                  onClick={() => setFilter(f)}
                >
                  {f}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <table data-stack-table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="px-5 py-2.5 text-left text-[13px] font-medium text-ds-text-secondary">Type</th>
              <th className="px-5 py-2.5 text-left text-[13px] font-medium text-ds-text-secondary">Objective</th>
              <th className="px-5 py-2.5 text-left text-[13px] font-medium text-ds-text-secondary">Division</th>
              <th className="px-5 py-2.5 text-left text-[13px] font-medium text-ds-text-secondary">External ID</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((obj) => (
              <tr key={obj.id} className="border-t border-ds-border">
                <td className="px-5 py-3 text-[13px] text-ds-text-primary" data-label="Type">
                  {obj.type === "CORPORATE" ? "Corporate" : "Divisional"}
                </td>
                <td className="px-5 py-3" data-label="Objective">
                  <p className="text-[13px] font-medium text-ds-text-primary">{obj.title}</p>
                </td>
                <td className="px-5 py-3 text-[13px] text-ds-text-secondary" data-label="Division">
                  {obj.division ?? "—"}
                </td>
                <td className="px-5 py-3 font-mono text-[13px] text-ds-text-secondary" data-label="External ID">
                  {obj.external_id}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border-t border-ds-border px-5 py-3">
          <p className="text-[13px] text-ds-text-secondary">
            Showing {filtered.length} of {objectives.length} objectives
          </p>
        </div>
      </section>
    </div>
  );
}
