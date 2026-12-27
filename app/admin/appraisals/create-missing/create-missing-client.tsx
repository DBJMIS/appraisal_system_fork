"use client";

import { useState } from "react";
import { formatCycleLabel } from "@/lib/midyear-config";

type CreateMissingResult = {
  created: number;
  createdWithoutSupervisor: string[];
  alreadyExisted: string[];
  notEligible: string[];
  failed: string[];
};

export type MissingAppraisalPerson = { id: string; name: string; detail: string };

export function CreateMissingClient({ people, cycleName }: { people: MissingAppraisalPerson[]; cycleName: string | null }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CreateMissingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
  const names = (ids: string[]) => ids.map(nameOf).join(", ");

  const run = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/appraisals/create-missing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee_ids: people.map((p) => p.id) }),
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
      {people.length === 0 ? (
        <p className="text-[13px] text-ds-text-secondary" data-create-missing-empty>
          The latest sync run did not flag anyone who needs an appraisal.
        </p>
      ) : (
        <div className="rounded-ds-panel border border-ds-border-subtle bg-ds-bg-card px-4 py-3" data-create-missing-list>
          <p className="text-[13px] text-ds-text-primary">
            {people.length === 1 ? "This employee" : `These ${people.length} employees`} will get a draft annual appraisal
            {cycleName ? ` for ${formatCycleLabel(cycleName)}` : ""}. Eligibility and supervisor are checked against HRMIS for each person
            when you create them; anyone who already has an appraisal is left unchanged.
          </p>
          <ul className="mt-2 space-y-1 text-[13px]">
            {people.map((p) => (
              <li key={p.id} data-create-missing-person={p.id}>
                <span className="font-medium text-ds-text-primary">{p.name}</span>
                {p.detail && <span className="text-ds-text-secondary"> · {p.detail}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        onClick={run}
        disabled={running || people.length === 0}
        className="inline-flex h-11 items-center rounded-ds-button bg-ds-accent px-4 text-sm font-medium text-ds-on-primary hover:bg-ds-accent-hover disabled:opacity-60 md:h-10"
      >
        {running ? "Creating…" : `Create missing appraisals (${people.length})`}
      </button>

      {result && (
        <div className="space-y-1 text-[13px]" data-create-missing-result>
          <p style={{ color: "var(--ds-success)" }}>
            Created {result.created}. Already had an appraisal: {result.alreadyExisted.length}.
          </p>
          {result.createdWithoutSupervisor.length > 0 && (
            <p style={{ color: "var(--ds-warning)" }}>
              {result.createdWithoutSupervisor.length} appraisal(s) were created without a supervisor because HRMIS has
              none. Assign a supervisor from each appraisal before planning can be approved:{" "}
              {names(result.createdWithoutSupervisor)}
            </p>
          )}
          {result.notEligible.length > 0 && (
            <p style={{ color: "var(--ds-warning)" }}>Not eligible in HRMIS, not created: {names(result.notEligible)}</p>
          )}
          {result.failed.length > 0 && <p style={{ color: "var(--ds-error)" }}>Failed, try again: {names(result.failed)}</p>}
        </div>
      )}
      {error && (
        <p className="text-[13px]" style={{ color: "var(--ds-error)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
