import Link from "next/link";
import type { ActionAudience, ActionItem, ActionItems } from "@/lib/action-items";

type LinkTo = { href: string; label: string };
const GROUPS: { audience: ActionAudience; heading: string; more: LinkTo; standing?: LinkTo }[] = [
  { audience: "employee", heading: "Your appraisal", more: { href: "/appraisals", label: "My appraisals" } },
  { audience: "supervisor", heading: "Your team", more: { href: "/appraisals", label: "All team appraisals" } },
  {
    audience: "hr",
    heading: "HR",
    more: { href: "/admin/appraisals", label: "All appraisals" },
    standing: { href: "/admin/appraisals/exceptions", label: "Workflow exceptions: missing supervisors, leavers, open e-signatures" },
  },
];
const LIMIT = 6;

function Group({ heading, items, unavailable, more, standing }: { heading: string; items: ActionItem[]; unavailable: boolean; more: LinkTo; standing?: LinkTo }) {
  return (
    <div data-action-group={heading} className="min-w-0">
      <h3 className="m-0 mb-1.5 text-[11px] font-semibold uppercase tracking-[.07em] text-ds-text-secondary">
        {heading}
        {!unavailable && <span className="ml-1.5 font-normal normal-case tracking-normal">({items.length})</span>}
      </h3>
      {unavailable ? (
        <p className="m-0 text-[12px] text-ds-warning">Could not be loaded. Refresh the page to try again.</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-[12px] text-ds-text-secondary">Nothing needs your action.</p>
      ) : (
        <ul className="m-0 list-none space-y-1.5 p-0">
          {items.slice(0, LIMIT).map((item) => (
            <li key={item.key}>
              <Link href={item.href} data-action-item={item.key} className="group block rounded-[6px] px-2 py-1.5 hover:bg-ds-surface">
                <span className="block text-[13px] font-semibold text-ds-text-primary group-hover:underline">{item.title}</span>
                <span className="block text-[12px] text-ds-text-secondary">{item.detail}</span>
              </Link>
            </li>
          ))}
          {items.length > LIMIT && (
            <li>
              <Link href={more.href} className="px-2 text-[12px] font-medium text-ds-accent hover:underline">
                {items.length - LIMIT} more · {more.label} →
              </Link>
            </li>
          )}
        </ul>
      )}
      {standing && (
        <Link href={standing.href} data-action-standing className="mt-1.5 block px-2 text-[12px] font-medium text-ds-accent hover:underline">
          {standing.label} →
        </Link>
      )}
    </div>
  );
}

/** One place for everything waiting on this person, grouped by role; each item opens the task itself. */
export function ActionRequiredPanel({ items, showEmployee, showSupervisor, showHr }: { items: ActionItems; showEmployee: boolean; showSupervisor: boolean; showHr: boolean }) {
  const shown = GROUPS.filter((g) => (g.audience === "employee" ? showEmployee : g.audience === "supervisor" ? showSupervisor : showHr));
  if (shown.length === 0) return null;
  const total = shown.reduce((n, g) => n + items[g.audience].length, 0);
  return (
    <section aria-labelledby="action-required-heading" data-action-required className="mx-auto max-w-7xl rounded-ds-panel border border-ds-border bg-white px-5 py-4">
      <h2 id="action-required-heading" className="m-0 mb-3 text-[14px] font-semibold text-ds-text-primary">
        Action required{total > 0 ? ` (${total})` : ""}
      </h2>
      <div className={`grid grid-cols-1 gap-5 ${shown.length > 1 ? "md:grid-cols-2" : ""} ${shown.length > 2 ? "lg:grid-cols-3" : ""}`}>
        {shown.map((g) => (
          <Group key={g.audience} heading={g.heading} items={items[g.audience]} unavailable={items.unavailable.includes(g.audience)} more={g.more} standing={g.standing} />
        ))}
      </div>
    </section>
  );
}
