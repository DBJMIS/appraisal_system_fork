"use client";

import { useState } from "react";

type CreateMissingResult = {
  created: number;
  createdWithoutSupervisor: string[];
  alreadyExisted: string[];
  notEligible: string[];
  failed: string[];
};

export function CreateMissingClient({ employeeIds }: { employeeIds: string[] }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CreateMissingResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/appraisals/create-missing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee_ids: employeeIds }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<CreateMissingResult> & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to create appraisals");
        return;
      }
      setResult({
        created: data.created ?? 0,
        createdWithoutSupervisor: data.createdWithoutSupervisor ?? [],
        alreadyExisted: data.alreadyExisted ?? [],
        notEligible: data.notEligible ?? [],
        failed: data.failed ?? [],
      });
    } catch {
      setError("Failed to create appraisals");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <button
        onClick={run}
        disabled={running || employeeIds.length === 0}
        className="rounded-[8px] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-60"
        style={{ background: "#8a5a00" }}
      >
        {running ? "Creating…" : `Create missing appraisals (${employeeIds.length})`}
      </button>

      {result && (
        <div className="space-y-1 text-[13px]" data-create-missing-result>
          <p style={{ color: "#2e7d4f" }}>
            Created {result.created}. Already had an appraisal: {result.alreadyExisted.length}.
          </p>
          {result.createdWithoutSupervisor.length > 0 && (
            <p style={{ color: "#8a5a00" }}>
              {result.createdWithoutSupervisor.length} appraisal(s) were created without a supervisor because HRMIS has
              none. Assign a supervisor from each appraisal before planning can be approved:{" "}
              {result.createdWithoutSupervisor.join(", ")}
            </p>
          )}
          {result.notEligible.length > 0 && (
            <p style={{ color: "#8a5a00" }}>
              Not eligible in HRMIS, not created: {result.notEligible.join(", ")}
            </p>
          )}
          {result.failed.length > 0 && (
            <p style={{ color: "#b42318" }}>Failed, try again: {result.failed.join(", ")}</p>
          )}
        </div>
      )}
      {error && (
        <p className="text-[13px]" style={{ color: "#b42318" }}>
          {error}
        </p>
      )}
    </div>
  );
}
