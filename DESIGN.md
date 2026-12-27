# DBJ Ascend design system

Presentation rules for the appraisal screens. Behaviour, stored values, permissions and scoring stay with the application.

## Tokens

Values live in `app/globals.css` as `--ds-*`. `lib/design-tokens.ts` only references those variables.

| Token | Value | Use |
| --- | --- | --- |
| `--ds-canvas` | `#f7f8f9` | Page background behind white panels |
| `--ds-background` | `#ffffff` | Panels and controls |
| `--ds-surface` | `#f3f3f3` | Quiet fills |
| `--ds-text-primary` | `#0d0d0d` | Titles and body |
| `--ds-text-secondary` | `#646f79` | Secondary text and placeholders |
| `--ds-text-muted` | `#8b949e` | Disabled text and decoration only |
| `--ds-accent` | `#0d0e10` | Main buttons and focus |
| `--ds-border` | `#e7e7e7` | Panel hairlines |
| `--ds-border-control` | `#8b949e` | Field borders |
| `--ds-radius-button`, `--ds-radius-control` | 8px | Buttons and fields |
| `--ds-radius-panel` | 12px | Panels |

Success, warning, error and lavender families stay as defined in `globals.css`. Do not add a second palette. Chart.js needs concrete colours, so the score chart keeps the token hex values rather than `var(--ds-*)`.

## Components

Shared pieces are in `components/ui/`: Button, Input, Select, Textarea, Checkbox, Label, Card, Table, Tabs, Badge, StatusBadge, Dialog, AlertDialog, Toast, Tooltip, EmptyState, Progress, Avatar, PageHeader, RatingControl, Drawer, Skeleton, AppraisalProgress, Field.

- One black button per view, for the main action. Other actions are outline or ghost.
- `PageHeader` puts the title first. It does not render a decorative icon.
- Status uses `StatusBadge` and `lib/appraisal-status-display.ts`. On-screen role wording says Supervisor.
- Tables use sentence-case headers. Below 768px, wide tables with `data-stack-table` become labelled cards.
- Dates on screen use `formatDisplayDate`. Stored formats, PDF and Excel stay unchanged.

## Rules

- Page padding follows the shell. Panels are white, 1px border, no shadow.
- Do not rank or sort people by score.
- Do not show a switched-off feature.
- ESLint rule `design-system/no-raw-controls-or-hex` blocks a raw `button`, `input`, `select` or `textarea`, and a hardcoded colour, outside `components/ui/`.

## Justified exceptions

These files still use a native control or a colour the shared components do not cover. The reason is listed here so a later change can remove the exception.

- Microsoft sign-in mark on `/login`: the four brand colours are part of that mark.
- `components/dashboard/ScoreDistributionChart.tsx` and `lib/dashboard-hr-stats.ts`: Chart.js cannot use CSS variables.
- `components/appraisal/workplan/evidence-icons.ts`: file-type colours that are not status tokens.
- Native controls remain in the appraisal workplan, competency, check-in, sign-off and evidence components, and in the admin, 360, HR and shell files named in `eslint.config.mjs`. Those controls keep existing handlers, keyboard behaviour and stored values. Replacing them is a later presentation change, not a behaviour change.
- Remaining inline styles set dynamic widths, hover borders, chart sizes, or the login background image. Static colours in those styles use `--ds-*` tokens.
- `AlertDialogCancel` in `ConfirmActionDialog` stays a Radix cancel control. The confirm action and note field use the shared Button and Textarea.
- `components/ui/section-header.tsx` stays because `tests/components/ui-primitives.test.ts` still imports it.

`components/ui/alert.tsx` and `components/ui/separator.tsx` were unused and were removed.
