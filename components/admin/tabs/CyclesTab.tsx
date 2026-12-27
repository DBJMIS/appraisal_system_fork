"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { useAdminPanel } from "../AdminPanelContext";
import {
  CardWrapper,
  ActionButton,
  IconButton,
  RefreshIcon,
  PlusIcon,
  PencilIcon,
  PlayIcon,
  LockIcon,
  cycleToForm,
  cycleMidyearStatus,
} from "../admin-shared";
import { fiscalYearLabel, formatCycleLabel } from "@/lib/midyear-config";
import { formatDisplayDate } from "@/lib/display-date";

export function CyclesTab() {
  const {
    cycles,
    load,
    setCycleModal,
    setCycleStatus,
    emptyCycleForm,
  } = useAdminPanel();
  const [closingId, setClosingId] = useState<string | null>(null);
  const closing = cycles.find((cycle) => cycle.id === closingId) ?? null;

  return (
    <CardWrapper
      title="Appraisal cycles"
      subtitle="Manage appraisal periods and their status"
      rightAction={
        <div className="flex flex-wrap gap-2">
          <IconButton onClick={load}><RefreshIcon /></IconButton>
          <ActionButton variant="primary" onClick={() => setCycleModal({ open: true, mode: "create", data: emptyCycleForm })}><PlusIcon /> Create cycle</ActionButton>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table data-stack-table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-ds-border">
              {["Cycle", "Period", "Status", "Phase", "Mid-Year", "Actions"].map((label) => (
                <th key={label} className="px-3 py-2 text-[13px] font-medium text-ds-text-secondary">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cycles.map((c) => {
              const midyear = cycleMidyearStatus(c);
              return (
                <tr key={c.id} className="border-b border-ds-border last:border-b-0">
                  <td data-label="Cycle" className="px-3 py-3">
                    <span className="block text-[14px] font-semibold text-ds-text-primary">{formatCycleLabel(c.name)}</span>
                    <span className="block text-[12px] text-ds-text-secondary">
                      {c.cycle_type.replace("_", " ")} · {fiscalYearLabel(c.fiscal_year) ?? c.fiscal_year}
                    </span>
                  </td>
                  <td data-label="Period" className="px-3 py-3 text-[13px] text-ds-text-primary">
                    {formatDisplayDate(c.start_date)} – {formatDisplayDate(c.end_date)}
                  </td>
                  <td data-label="Status" className="px-3 py-3"><StatusBadge status={c.status} /></td>
                  <td data-label="Phase" className="px-3 py-3 text-[13px] text-ds-text-secondary">{c.phase?.trim() ? c.phase : "Not set"}</td>
                  <td data-label="Mid-Year" className="px-3 py-3 text-[13px] text-ds-text-primary" data-midyear-status={midyear} title={midyear !== "Off" && c.midyear_due_date ? `Due ${formatDisplayDate(c.midyear_due_date)}` : undefined}>
                    {midyear}
                  </td>
                  <td data-label="Actions" className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <IconButton onClick={() => setCycleModal({ open: true, mode: "edit", id: c.id, data: cycleToForm(c) })}><PencilIcon /></IconButton>
                      {c.status === "draft" && <ActionButton onClick={() => setCycleStatus(c.id, "open")}><PlayIcon /> Open</ActionButton>}
                      {(c.status === "open" || c.status === "draft") && (
                        <ActionButton onClick={() => setClosingId(c.id)}><LockIcon /> Close cycle</ActionButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <AlertDialog open={closing != null} onOpenChange={(open) => { if (!open) setClosingId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Close cycle</AlertDialogTitle>
            <AlertDialogDescription>
              {closing ? `${formatCycleLabel(closing.name)}. ` : ""}
              Mid-Year and reminder settings lock, reminders stop, and reopening uses the Open action, which also creates appraisals.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!closingId) return;
                const id = closingId;
                setClosingId(null);
                void setCycleStatus(id, "closed");
              }}
            >
              Close cycle
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CardWrapper>
  );
}
