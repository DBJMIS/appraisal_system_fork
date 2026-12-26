# Batch 8A closeout: residual defects and release candidate

Local closeout after the Batch 8A assessment. Nothing was pushed, merged, deployed, or applied to a live database. No live email, Adobe Sign, HRMIS, Microsoft Graph, or AI call was made. `.env` was not read. `stash@{0}` was left in place. `master` was not merged.

Verification below refers to the final local commit on `production-readiness`, recorded in section 1 after that commit exists.

## 1. Release candidate

| Item | Result |
| --- | --- |
| Branch | `production-readiness` |
| Checkpoint before closeout fixes | `3c19223f55152a53b911689c009528a5bf656950` — Batch 7 operations and Batch 8A corrections |
| Previous HEAD | `0a98795f32688af254c63694d8d01715a9f764c9` — Batch 6 |
| Batch 7 | Restored and included in the checkpoint. UI audit files were not present |
| `stash@{0}` | Still present: `ui-audit: preserve production-readiness working tree` |
| Secrets and temporary files | Working tree review found no credential files, private keys, or UI-audit output. `tsconfig.tsbuildinfo` was restored and not committed |

The first closeout commit was `1f8a38dcf51356f51374b7329d3116ed4a778547`. The verified release candidate is the following local commit on `production-readiness`. Its exact identifier is reported with this closeout, because a commit cannot contain its own hash.

## 2. Dependency vulnerability register

Initial `npm audit --omit=dev`: 26 vulnerabilities, 2 critical, 19 high, 5 moderate. Forced upgrades were not used. `npm audit fix --force` was not run.

Compatible upgrades applied:

| Package | From | To | Why |
| --- | --- | --- | --- |
| `next` | 16.1.6 | 16.5.3 | Critical Next.js advisories, including unauthenticated remote code execution. Same major version |
| `next-auth` | 4.24.13 | 4.24.15 | Critical Auth.js email-normalizer bypass, plus the malformed Bearer and OAuth cookie findings. Stayed on NextAuth 4 |
| `axios` | 1.13.6 | 1.23.0 | Direct dependency used for outbound HTTP. Same major version |
| `postcss` | 8.5.8 | 8.5.35 | Direct development dependency reported by the production audit. Same major version |

`eslint-config-next` was returned to 16.1.6, and `eslint-plugin-react-hooks` was pinned to 7.0.1. The 16.5.3 lint config reported 53 errors on code this closeout did not change. The previous lint result was 0 errors and 13 warnings, and that result was restored. This is not a framework migration.

After remediation, `npm audit --omit=dev` reports 11 high vulnerabilities and no critical vulnerabilities. Unresolved advisories were not suppressed.

| Package | Installed | Advisory | Severity | Prod/dev | Direct/transitive | Used by DBJ Ascend | Applicability | Remediation | Compatibility | Residual risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `next` | 16.5.3 | Critical and high advisories affecting `>=16.0.0` through `16.4.4`, including GHSA-p293-qw3h-jr36, GHSA-2xp9-vwfh-vxw4, GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr | Critical before upgrade | Production | Direct | Yes. Application framework | Was applicable | Upgraded to 16.5.3 | Production build passed | Cleared on the installed version |
| `next-auth` | 4.24.15 | GHSA-7rqj-j65f-68wh, GHSA-xmf8-cvqr-rfgj, GHSA-x445-f3h2-j279 | Critical before upgrade | Production | Direct | Yes. Sessions and `getToken` | Was applicable | Upgraded to 4.24.15 | Auth tests passed | Cleared on the installed version |
| `axios` | 1.23.0 | Multiple advisories below 1.22.0, including SSRF, prototype pollution, and header injection | High before upgrade | Production | Direct | Yes. Server HTTP calls | Was applicable | Upgraded to 1.23.0 | Suite passed | Cleared on the installed version |
| `xlsx` | 0.18.5 | GHSA-4r6h-8v6p-xvw6 prototype pollution; GHSA-5pgg-2g8v-p4x9 ReDoS | High | Production | Direct | Yes. Workplan upload and export, AchieveIt operational-plan upload | Applicable. Uploaded and imported spreadsheets are untrusted | No npm fix. Parser replacement was not done, because Excel import and export must keep the current workbook behaviour | Compensating controls in `lib/spreadsheet-guard.ts`: 5 MB, 20 sheets, 5,000 rows, formulas and HTML disabled | Residual high. Not a critical advisory. Upload handling is constrained, not removed |
| `zod` | 3.25.76 | GHSA-mrhx-c7xc-m3w5 | High | Production | Direct, and transitive through `chromium-bidi` | Request validation and the PDF browser stack | Possible denial of service on oversized input | Fix is Zod 4, a breaking change. Not migrated | Would require a validation rewrite | Residual high |
| `puppeteer` / `puppeteer-core` | 24.39.1 / 24.40.0 | Range through 25.12.0. Audit's offered fix is a downgrade to 19.8.x | High | Production | Direct | Yes. Appraisal PDF rendering | Applicable to PDF generation. Browser download and proxy packages are install-time or environment concerns | Downgrade refused. Puppeteer 26 is a major upgrade and was not taken in this closeout | Current PDF path kept | Residual high |
| `@puppeteer/browsers`, `extract-zip`, `basic-ftp`, `get-uri`, `pac-proxy-agent`, `proxy-agent`, `chromium-bidi` | As locked under Puppeteer 24 | Same Puppeteer advisory chain, including extract-zip symlink writes | High | Production | Transitive | Only through PDF rendering and browser install | Limited at runtime if the browser is already present; still part of the production tree | Same as Puppeteer. Force downgrade refused | No PDF code change | Residual high |

Spreadsheet use preserved:

- Workplan upload parses the workbook in the browser, then the existing import routes save mapped rows.
- Workplan export still reads the bundled DBJ template and writes the workbook.
- Operational-plan upload still parses an AchieveIt workbook on the server.

## 3. Residual functional defects corrected

| Id | Correction |
| --- | --- |
| N-04 | `/hr/review` lists `HR_REVIEW` and `COMPLETE`. Completed rows are read-only. The page requires the HR report role and is linked from the HR menu |
| N-08 | Cycle readiness names employees with no supervisor from the latest successful employee sync, or from primary reporting lines if no successful sync is stored. The warning tells HR to assign a supervisor and that an appraisal without one cannot be submitted |
| N-09 | Mandatory cycle-open blockers were already enforced by `openCycle`. Warnings must now be acknowledged by the API. A direct call cannot skip that confirmation |
| `/hr/review` empty queue | Obsolete lowercase statuses were the reason the page returned nothing. Official stored scores were already used |

## 4. Security defects corrected

| Id | Correction |
| --- | --- |
| N-05 | `PATCH /api/hr/recommendations` is HR only. It refuses the caller's own appraisal, refuses any status other than HR Review, refuses completed and cancelled records, and writes an audit row |
| N-07 | Confidential HR figures, the organisation appraisal list, dashboard score insights, and 360 results require the HR role. A system administrator role alone does not grant them. Report pages, exports, and drill-downs use the same rule |
| Employee session | Every request checks `employees.is_active` when an employee id is present. An inactive or missing employee cannot keep employee or supervisor access through an existing session. Historical appraisals are not deleted |
| Technical administrator | An active `app_users` administrator with no employee record keeps the admin role. An administrator linked to an inactive employee keeps admin only; HR and employee access end |
| HRMIS outage | A failed HRMIS lookup no longer clears an employee id already on the session. Access still depends on the local employee row. If that row cannot be read, access fails closed. A stale local "active" flag remains a sync dependency |
| N-06 | Informal check-ins may still be edited after In progress, which the existing lifecycle test records. Writes are refused when the appraisal is Complete or Cancelled. Informal writes are audited. They do not change approved objectives, frozen Mid-Year snapshots, or official scores |
| N-10 | `/api/admin/midyear/window-notices` accepts a scheduler request without a session and still requires `CRON_SECRET`. GET is the scheduler entry. The job is not added to `vercel.json`. A missed run can be retried; each supervisor is notified once per appraisal |
| Adobe webhook | Production refuses requests when `ADOBE_SIGN_WEBHOOK_URL_TOKEN` is missing. The client id remains an identifier, not a secret. Agreement state is still re-read from Adobe |

## 5. Features disabled pending authorization

| Feature | State |
| --- | --- |
| Microsoft Graph evidence collection | Off unless `EVIDENCE_COLLECTION_ENABLED=true`. Collect, suggestion, and suggestion-detail routes return 404 and do not request a Graph token. The appraisal page does not show the scan. Manual evidence upload and the rest of the appraisal workflow are unchanged |
| Employee synchronisation schedule | Still disabled. `EMPLOYEE_SYNC_SCHEDULE_ENABLED` is unchanged. Not in `vercel.json` |
| Mid-Year window schedule | Reachable and authenticated, but not scheduled |
| Policy switches | Workplan agreement at submission, HR return, cancellation, and delegation remain off |

Graph collection, if later approved, uses an application token (`client_credentials`) and can read a named employee's mail, calendar, and SharePoint files. Tenant-wide application permissions are required for that pattern. That approval is not recorded, so the feature stays off. No additional Graph permission was requested.

## 6. Outstanding HR policy decisions

No item in `docs/hr-decisions.md` has been confirmed by HR. Unconfirmed policy was not used to delay the technical corrections above.

**Required before staging:** none of the open HR policy items. Staging still needs the technical prerequisites in section 8.

**Required before controlled employee UAT:**

- Q2 / W3 — scoring when a section has nothing to rate
- B6-3 — returning a signed appraisal
- Q10 / W8 — management track for appraisals approved before 0082
- Q1, Q3–Q9, Q11, Q12 — scoring rules currently applied by the code
- B7-4 — whether recommendation decisions stay on `/hr/review` after HR confirms the rules. The page now lists current records; the decision rules themselves are still unconfirmed
- Informal check-in editing after In progress — monitoring continues, and completed records are locked. HR still needs to confirm whether later-stage informal edits should remain

**Required before production rollout:**

- B6-1, W2, W1 — switches that stay off until decided
- W7 — appraisals with no supervisor
- B7-2 — leavers' open appraisals
- B6-7 — mid-cycle joiners
- W6 — whether any administrator needs appraisal content. The restrictive rule is in force: admin alone does not grant it
- B6-15 — AI use. Evidence collection stays off
- B7-1, B7-3, B7-N1

**Optional future enhancements:** B6-12 supervisor search, B6-14 competency library, and other usability items already marked as such in the decision register.

## 7. Database and integration dependencies

- Live database was last inferred at migration 0068. Migrations 0069–0085 are in the repository and were replayed locally. They were not applied to a live database.
- Duplicate migration versions 0049 and 0063 remain intentionally un-renumbered.
- Staging needs `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, Entra settings, Supabase URL and service role, `CRON_SECRET`, Adobe integration settings, `ADOBE_SIGN_WEBHOOK_CLIENT_IDS`, and `ADOBE_SIGN_WEBHOOK_URL_TOKEN`.
- Adobe staging reconciliation must include in-flight agreements and historical signed agreements. Do not cancel existing agreements or regenerate historical signed documents. Confirm each open agreement by reading its state from Adobe. A missing production webhook token fails closed.
- Live Adobe, email, and HRMIS remain unverified.
- Employee sync stays manual until a staging sync is approved.

## 8. Regression results

These results are for the working tree that became the final commit. They are not results for the uncommitted tree alone.

| Check | Result |
| --- | --- |
| TypeScript | `tsc --noEmit` passed |
| Lint | 0 errors, 13 warnings |
| Production build | Passed on Next.js 16.5.3 |
| Full suite, pass 1 | 138 files, 2691 tests, 0 failed |
| Full suite, pass 2 | 138 files, 2691 tests, 0 failed |
| Migration replay | 194 tests passed, inside both full-suite passes |
| Annual end-to-end scenarios | `tests/e2e/workflow-annual.test.ts`: 77 tests passed, including E2E-01 through E2E-06 and E2E-09 through E2E-20 |
| Mid-Year end-to-end scenarios | `tests/e2e/workflow-midyear.test.ts`: 4 tests passed, E2E-07 and E2E-08 |
| Scoring and snapshots | Scoring matrix, snapshot route, snapshot library, and snapshot guard tests passed in both full-suite passes |
| Notifications and scheduling | Notification architecture, reminder operations, and Mid-Year window tests passed with mocked email and Graph |
| Administrator and HR separation | Dashboard insights, 360 results, evidence access, and middleware checks for confidential HR pages passed |

These two full-suite passes were run after the administrator and HR separation corrections.

Earlier failed runs, captured in full:

1. First full suite after the code changes: 2 failed, 2684 passed. `tests/api/checkins-midyear-inputs.test.ts` expected informal saves to write only check-in responses. The new audit row was the extra write. The tests were updated to expect that audit row. Output ended with `Tests 2 failed | 2684 passed (2686)`.
2. One later full suite passed all 2686 tests and then exited 1 because of an unhandled timer after teardown: `ReferenceError: window is not defined` from `components/appraisal/WorkplanSection.tsx` during `tests/components/final-review-workplan.test.ts`. The following full suite passed with no unhandled error.

## 9. Updated defect closure matrix

| Id | Closeout disposition |
| --- | --- |
| F-07 | Production webhook now requires the URL token as well as the client id. Live Adobe registration is still unverified |
| F-09 | `/hr/review` uses current statuses |
| F-11 | Recommendation writes and completed-appraisal check-in writes are locked |
| F-22 | `xlsx` still has no fix. Upload limits are in place. Residual high risk remains |
| N-04 | Corrected |
| N-05 | Corrected |
| N-06 | Completed and cancelled records are locked. Later-stage informal monitoring remains, pending HR confirmation |
| N-07 | Corrected. Dashboard figures, All Appraisals, score insights, and 360 results require HR |
| N-08 | Corrected |
| N-09 | Corrected |
| N-10 | Scheduler path corrected and left unscheduled |
| N-11 | Disabled pending privacy approval |
| N-12 | Critical advisories cleared. Residual high advisories remain for `xlsx`, Zod, and Puppeteer |

## 10. Staging and production blocker register

| Id | Description | Blocks |
| --- | --- | --- |
| B-02 | Live database inferred at 0068; 0069–0085 not applied or verified | Staging |
| B-03 | Migration history unread; duplicate versions 0049 and 0063 | Staging |
| B-04 | Existing signed appraisals, pre-snapshot scores, and agreements without a snapshot link | Controlled pilot |
| B-05 | Management track not frozen for pre-0082 approvals | Controlled pilot |
| B-06 | Missing technical competencies or weights that do not total 100 | Controlled pilot |
| B-07 | Legacy or stale approvals | Controlled pilot |
| B-08 | HR return of a signed appraisal remains switched off | Controlled pilot, for those records |
| B-10 | Live Adobe, email, and HRMIS unverified | Controlled pilot |
| B-12 | Residual high advisories: `xlsx`, Zod 3, Puppeteer 24. No remaining production critical advisory | Controlled pilot |
| B-14 | Historical `signed_pdf_url` values may still be stored | Controlled pilot |
| B-15 | Open HR policy decisions | Controlled pilot |
| B-17 | Staging secrets, including the Adobe webhook URL token, are not confirmed | Staging |
| B-18 | Graph evidence collection is disabled until privacy approval | Does not block staging. The appraisal workflow does not use it |
| B-19 | Mid-Year window job and employee sync are not scheduled | Does not block staging |

B-01 is closed by the local commits on `production-readiness`. B-13 is closed locally. B-16 is reduced to an HR confirmation; completed records are locked.

## Verdict

Ready for isolated staging validation.

Staging still has to apply and verify migrations, confirm secrets, and reconcile existing Adobe agreements. Those are staging activities, not further local defect correction. Production rollout remains blocked by live database verification, residual high dependency risk, live integrations, and unconfirmed HR policy.
