"use client";

import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";

export function GrowingTextarea({
  value,
  onChange,
  placeholder,
  ariaLabel,
  required,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  required?: boolean;
}) {
  return (
    <Textarea
      rows={2}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-required={required || undefined}
      onChange={(event) => onChange(event.target.value)}
      className="min-h-[2.75rem] resize-none"
    />
  );
}

export function ClampText({ text, lines = 3 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const value = text.trim();
  if (!value) return <span className="text-ds-text-secondary">—</span>;
  const long = value.length > 140 || value.split("\n").length > lines;
  return (
    <div className="min-w-0">
      <p
        className="m-0 whitespace-pre-wrap break-words text-[12.5px] leading-[1.4] text-ds-text-secondary"
        style={open || !long ? undefined : { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}
      >
        {value}
      </p>
      {long && (
        <button
          type="button"
          className="mt-0.5 text-[12px] font-medium text-ds-text-primary underline-offset-2 hover:underline"
          onClick={() => setOpen((current) => !current)}
        >
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

export function ObjectiveLinkControls({
  corporateLabel,
  divisionalLabel,
  canLinkDivisional,
  onLinkCorporate,
  onClearCorporate,
  onLinkDivisional,
  onClearDivisional,
}: {
  corporateLabel: string | null;
  divisionalLabel: string | null;
  canLinkDivisional: boolean;
  onLinkCorporate: () => void;
  onClearCorporate: () => void;
  onLinkDivisional: () => void;
  onClearDivisional: () => void;
}) {
  return (
    <div className="mt-2 flex flex-col gap-1 text-[12px]" data-objective-links>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {corporateLabel ? (
          <>
            <button type="button" className="font-medium text-ds-text-primary underline-offset-2 hover:underline" onClick={onLinkCorporate}>
              Change corporate objective
            </button>
            <button type="button" className="font-medium text-ds-text-primary underline-offset-2 hover:underline" onClick={onClearCorporate}>
              Remove corporate objective
            </button>
          </>
        ) : (
          <button type="button" className="font-medium text-ds-text-primary underline-offset-2 hover:underline" onClick={onLinkCorporate}>
            Link corporate objective
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {divisionalLabel ? (
          <>
            <button type="button" className="font-medium text-ds-text-primary underline-offset-2 hover:underline" onClick={onLinkDivisional}>
              Change divisional objective
            </button>
            <button type="button" className="font-medium text-ds-text-primary underline-offset-2 hover:underline" onClick={onClearDivisional}>
              Remove divisional objective
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={!canLinkDivisional}
            className="font-medium text-ds-text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-ds-text-secondary disabled:no-underline"
            onClick={onLinkDivisional}
          >
            Link divisional objective
          </button>
        )}
      </div>
    </div>
  );
}
