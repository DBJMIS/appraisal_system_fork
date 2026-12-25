"use client";

import React, { useEffect, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmNoteField {
  label: string;
  placeholder?: string;
  /** Characters required after trimming; 0 makes the note optional. */
  minLength?: number;
  maxLength?: number;
}

/**
 * Confirmation for a workflow step that hands the appraisal to someone else or cannot simply be undone.
 * `onConfirm` resolves to an error message to show in the dialog, or nothing when it succeeded.
 */
export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  busyLabel = "Working…",
  cancelLabel = "Cancel",
  onConfirm,
  note,
  confirmDisabled = false,
  destructive = false,
  dataAttr,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string;
  onConfirm: (note: string) => Promise<string | null | void>;
  note?: ConfirmNoteField;
  confirmDisabled?: boolean;
  destructive?: boolean;
  /** Stable hook for browser tests, e.g. "start-final-review". */
  dataAttr?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteValue, setNoteValue] = useState("");

  useEffect(() => {
    if (open) {
      setError(null);
      setNoteValue("");
    }
  }, [open]);

  const minLength = note?.minLength ?? 0;
  const trimmed = noteValue.trim();
  const noteShort = !!note && trimmed.length < minLength;
  const noteId = `confirm-note-${dataAttr ?? "action"}`;

  const confirm = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const failure = await onConfirm(trimmed);
      if (failure) setError(failure);
    } catch {
      setError("The action could not be completed. Check your connection and try again; nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogContent
        data-confirm-dialog={dataAttr ?? ""}
        className="max-h-[90vh] max-w-[520px] gap-0 overflow-y-auto rounded-ds-modal border-ds-border bg-white p-6 shadow-ds-popover"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <AlertDialogHeader className="space-y-2 text-left">
          <AlertDialogTitle className="text-[15px] font-semibold text-ds-accent">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-[13px] leading-relaxed text-ds-text-secondary">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children && <div className="mt-4 text-[13px] text-ds-text-primary">{children}</div>}
        {note && (
          <div className="mt-4 space-y-1.5">
            <label htmlFor={noteId} className="block text-[12px] font-semibold text-ds-text-primary">
              {note.label}
              {minLength > 0 ? <span className="text-ds-error"> *</span> : <span className="font-normal text-ds-text-secondary"> (optional)</span>}
            </label>
            <textarea
              id={noteId}
              required={minLength > 0}
              aria-required={minLength > 0}
              maxLength={note.maxLength ?? 2000}
              rows={3}
              value={noteValue}
              disabled={busy}
              placeholder={note.placeholder}
              onChange={(e) => {
                setNoteValue(e.target.value);
                if (error) setError(null);
              }}
              className="w-full rounded-[8px] border border-ds-border px-3 py-2 text-[13px] text-ds-text-primary focus:outline-none focus:ring-2 focus:ring-ds-accent/30"
            />
            {minLength > 0 && trimmed.length < minLength && (
              <p className="text-[11px] text-ds-text-secondary">At least {minLength} characters.</p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" data-confirm-dialog-error className="mt-3 text-[12px] text-ds-error">
            {error}
          </p>
        )}
        <AlertDialogFooter className="mt-6 gap-2 sm:space-x-0">
          <AlertDialogCancel
            disabled={busy}
            className="mt-0 h-auto rounded-[8px] border-ds-border bg-white px-4 py-2 text-[12px] font-semibold text-ds-text-secondary hover:border-ds-text-primary hover:bg-white hover:text-ds-text-primary"
          >
            {cancelLabel}
          </AlertDialogCancel>
          <button
            type="button"
            data-confirm-dialog-confirm
            disabled={busy || confirmDisabled || noteShort}
            onClick={confirm}
            className={`h-auto rounded-[8px] px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50 ${
              destructive ? "bg-ds-error hover:opacity-90" : "bg-ds-accent hover:bg-ds-accent-hover"
            }`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
