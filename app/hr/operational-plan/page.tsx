"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Upload, CheckCircle, Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/lib/display-date";

interface Cycle {
  id: string;
  cycle_year: string;
  label: string;
  is_active: boolean;
  uploaded_at: string;
  total_corp: number;
  total_dept: number;
  achieveit_plan_id?: string | null;
}

type UploadState = "idle" | "uploading" | "success" | "error";

interface UploadResult {
  corporate_objectives: number;
  department_objectives: number;
}

interface SyncResult {
  corporate_count: number;
  divisional_count: number;
  total_fetched: number;
  planId: string;
}

export default function OperationalPlanPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [cycleYear, setCycleYear] = useState("2025/2026");
  const [label, setLabel] = useState("2025/2026 Operational Plan");
  const [setActive, setSetActive] = useState(true);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [result, setResult] = useState<UploadResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [dragging, setDragging] = useState(false);

  const [syncPlanId, setSyncPlanId] = useState("");
  const [syncCycleYear, setSyncCycleYear] = useState("2025/2026");
  const [syncLabel, setSyncLabel] = useState("2025/2026 Operational Plan");
  const [syncSetAsActive, setSyncSetAsActive] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [syncPlanIdError, setSyncPlanIdError] = useState<string | null>(null);

  const loadCycles = useCallback(async () => {
    const res = await fetch("/api/operational-plan/cycles");
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data) ? data : [];
    setCycles(list);
    setSyncPlanId((prev) => {
      if (prev) return prev;
      const last = list.find((c: Cycle) => c.achieveit_plan_id);
      return last?.achieveit_plan_id ?? "";
    });
  }, []);

  useEffect(() => {
    loadCycles();
  }, [loadCycles]);

  const handleFile = (f: File) => {
    if (f.name.endsWith(".xlsx")) setFile(f);
  };

  const handleCycleYearChange = (v: string) => {
    setCycleYear(v);
    setLabel(`${v} Operational Plan`);
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploadState("uploading");
    setErrorMsg(null);
    setResult(null);

    const form = new FormData();
    form.append("file", file);
    form.append("cycle_year", cycleYear);
    form.append("label", label);
    form.append("set_active", String(setActive));

    try {
      const res = await fetch("/api/operational-plan/upload", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Upload failed");
      setResult(json.inserted);
      setUploadState("success");
      setFile(null);
      await loadCycles();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Upload failed");
      setUploadState("error");
    }
  };

  const handleSetActive = async (id: string) => {
    const res = await fetch(`/api/operational-plan/cycles/${id}/active`, { method: "PATCH" });
    if (res.ok) await loadCycles();
  };

  const handleSyncCycleYearChange = (v: string) => {
    setSyncCycleYear(v);
    setSyncLabel(`${v} Operational Plan`);
  };

  const handleSync = async () => {
    if (!syncPlanId.trim()) {
      setSyncPlanIdError("Plan ID is required");
      return;
    }
    setSyncPlanIdError(null);
    setSyncResult(null);
    setIsSyncing(true);
    try {
      const res = await fetch("/api/operational-plan/sync-achieveit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: syncPlanId.trim(),
          cycleYear: syncCycleYear,
          label: syncLabel,
          setAsActive: syncSetAsActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sync failed");
      setSyncResult(data);
      await loadCycles();
    } catch (err: unknown) {
      setSyncPlanIdError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <PageHeader
        title="Operational Plan"
        subtitle="Upload an AchieveIt export to populate appraisal objectives for the cycle."
      />

      <section className="rounded-ds-panel border border-ds-border bg-white p-5">
        <h2 className="text-ds-group text-ds-text-primary">Upload AchieveIt export</h2>
        <p className="mt-1 text-[13px] text-ds-text-secondary">.xlsx file. Corporate and divisional objectives will be extracted.</p>

        <div className="mt-5 flex flex-col gap-5">
          <div
            role="button"
            tabIndex={0}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files[0];
              if (f) handleFile(f);
            }}
            onClick={() => document.getElementById("xlsx-input")?.click()}
            onKeyDown={(e) => e.key === "Enter" && document.getElementById("xlsx-input")?.click()}
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-ds-panel border border-dashed py-10",
              dragging && "border-ds-accent bg-ds-surface",
              !dragging && !file && "border-ds-border-control bg-ds-surface hover:border-ds-accent",
              file && "border-ds-accent bg-ds-surface"
            )}
          >
            <input
              id="xlsx-input"
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
            />
            {file ? (
              <>
                <CheckCircle className="h-5 w-5 text-ds-text-primary" />
                <p className="text-[13px] font-semibold text-ds-text-primary">{file.name}</p>
                <p className="text-[13px] text-ds-text-secondary">{(file.size / 1024).toFixed(0)} KB · click to change</p>
              </>
            ) : (
              <>
                <Upload className="h-5 w-5 text-ds-text-secondary" />
                <p className="text-[13px] font-semibold text-ds-text-primary">Drop AchieveIt .xlsx export here</p>
                <p className="text-[13px] text-ds-text-secondary">or click to browse</p>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="upload-cycle-year" className="text-[13px] font-medium text-ds-text-primary">Cycle year</label>
              <Input
                id="upload-cycle-year"
                value={cycleYear}
                onChange={(e) => handleCycleYearChange(e.target.value)}
                placeholder="2025/2026"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="upload-label" className="text-[13px] font-medium text-ds-text-primary">Label</label>
              <Input
                id="upload-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="2025/2026 Operational Plan"
              />
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-ds-panel border border-ds-border px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ds-text-primary">Set as active cycle</p>
              <p className="mt-0.5 text-[13px] text-ds-text-secondary">Staff appraisals will draw objectives from this plan</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={setActive}
              aria-label="Set as active cycle"
              onClick={() => setSetActive((v) => !v)}
              className={cn(
                "relative mt-0.5 h-6 w-11 flex-shrink-0 overflow-hidden rounded-full border border-ds-border-control transition-colors",
                setActive ? "bg-ds-accent" : "bg-ds-surface"
              )}
            >
              <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform", setActive ? "translate-x-5" : "translate-x-0.5")} />
            </button>
          </div>

          {uploadState === "error" && errorMsg && (
            <p role="alert" className="rounded-ds-panel border border-ds-error-border bg-ds-error-subtle px-4 py-3 text-[13px] text-ds-error">{errorMsg}</p>
          )}

          {uploadState === "success" && result && (
            <div className="rounded-ds-panel border border-ds-border px-4 py-4">
              <p className="text-[13px] font-semibold text-ds-text-primary">Uploaded successfully</p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-[13px] text-ds-text-secondary">Corporate objectives</p>
                  <p className="text-[22px] font-semibold tabular-nums text-ds-text-primary">{result.corporate_objectives}</p>
                </div>
                <div>
                  <p className="text-[13px] text-ds-text-secondary">Divisional objectives</p>
                  <p className="text-[22px] font-semibold tabular-nums text-ds-text-primary">{result.department_objectives}</p>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="button" onClick={handleUpload} disabled={!file || uploadState === "uploading"}>
              {uploadState === "uploading" ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing…</> : "Upload and process"}
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-ds-panel border border-ds-border bg-white p-5">
        <h2 className="text-ds-group text-ds-text-primary">Sync from AchieveIt API</h2>
        <p className="mt-1 text-[13px] text-ds-text-secondary">Fetch objectives directly from AchieveIt by Plan ID.</p>
        <div className="mt-5 flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sync-plan-id" className="text-[13px] font-medium text-ds-text-primary">AchieveIt plan ID</label>
            <Input
              id="sync-plan-id"
              value={syncPlanId}
              onChange={(e) => { setSyncPlanId(e.target.value); setSyncPlanIdError(null); }}
              placeholder="Plan ID"
              className="font-mono"
            />
            <p className="text-[13px] text-ds-text-secondary">In AchieveIt, open the plan, open the options menu, then copy the Plan ID.</p>
            {syncPlanIdError && <p className="text-[13px] text-ds-error">{syncPlanIdError}</p>}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sync-cycle-year" className="text-[13px] font-medium text-ds-text-primary">Cycle year</label>
              <Input
                id="sync-cycle-year"
                value={syncCycleYear}
                onChange={(e) => handleSyncCycleYearChange(e.target.value)}
                placeholder="2025/2026"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sync-label" className="text-[13px] font-medium text-ds-text-primary">Label</label>
              <Input
                id="sync-label"
                value={syncLabel}
                onChange={(e) => setSyncLabel(e.target.value)}
                placeholder="2025/2026 Operational Plan"
              />
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-ds-panel border border-ds-border px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ds-text-primary">Set as active cycle</p>
              <p className="mt-0.5 text-[13px] text-ds-text-secondary">Staff appraisals will draw objectives from this plan</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={syncSetAsActive}
              aria-label="Set synced plan as active cycle"
              onClick={() => setSyncSetAsActive((v) => !v)}
              className={cn(
                "relative mt-0.5 h-6 w-11 flex-shrink-0 overflow-hidden rounded-full border border-ds-border-control transition-colors",
                syncSetAsActive ? "bg-ds-accent" : "bg-ds-surface"
              )}
            >
              <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform", syncSetAsActive ? "translate-x-5" : "translate-x-0.5")} />
            </button>
          </div>
          {syncResult && (
            <div className="rounded-ds-panel border border-ds-border px-4 py-4">
              <p className="text-[13px] font-semibold text-ds-text-primary">Synced successfully</p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-[13px] text-ds-text-secondary">Corporate</p>
                  <p className="text-[22px] font-semibold tabular-nums text-ds-text-primary">{syncResult.corporate_count}</p>
                </div>
                <div>
                  <p className="text-[13px] text-ds-text-secondary">Divisional</p>
                  <p className="text-[22px] font-semibold tabular-nums text-ds-text-primary">{syncResult.divisional_count}</p>
                </div>
                <div>
                  <p className="text-[13px] text-ds-text-secondary">Total fetched</p>
                  <p className="text-[22px] font-semibold tabular-nums text-ds-text-primary">{syncResult.total_fetched}</p>
                </div>
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <Button type="button" variant="outline" onClick={handleSync} disabled={isSyncing}>
              {isSyncing ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Syncing…</> : <><RefreshCw className="mr-2 h-4 w-4" /> Sync from API</>}
            </Button>
          </div>
        </div>
      </section>

      <section className="rounded-ds-panel border border-ds-border bg-white">
        <div className="border-b border-ds-border px-5 py-4">
          <h2 className="text-ds-group text-ds-text-primary">Uploaded cycles</h2>
          <p className="mt-1 text-[13px] text-ds-text-secondary">Previously uploaded operational plans</p>
        </div>

        {cycles.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-ds-text-secondary">No cycles uploaded yet</p>
        ) : (
          <div className="divide-y divide-ds-border">
            {cycles.map((c) => (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => router.push(`/admin/operational-plan/${c.id}`)}
                onKeyDown={(e) => e.key === "Enter" && router.push(`/admin/operational-plan/${c.id}`)}
                className="flex cursor-pointer flex-col gap-3 px-5 py-4 hover:bg-ds-surface sm:flex-row sm:items-center"
              >
                <span className={cn(
                  "inline-flex w-fit items-center rounded-ds-badge border px-2 py-0.5 text-xs font-medium",
                  c.is_active
                    ? "border-ds-success-border bg-ds-success-subtle text-ds-success"
                    : "border-ds-border bg-ds-surface text-ds-text-secondary"
                )}>
                  {c.is_active ? "Active" : "Inactive"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold text-ds-text-primary">{c.label}</p>
                  <p className="mt-0.5 text-[13px] text-ds-text-secondary">
                    {c.total_corp} corporate · {c.total_dept} divisional · {formatDisplayDate(c.uploaded_at)}
                    {c.achieveit_plan_id ? " · Synced via API" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!c.is_active && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSetActive(c.id);
                      }}
                    >
                      Set active
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      router.push(`/admin/operational-plan/${c.id}`);
                    }}
                  >
                    View details
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
