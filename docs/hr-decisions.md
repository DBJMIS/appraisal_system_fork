# HR decision register

**For:** HR leadership. **Prepared by:** MIS, after Batches 1-7 of the DBJ Ascend production-readiness work.

This register brings together every open question that needs an HR policy decision before, or soon after, go-live. Each entry states:
- what the system does today;
- the options;
- what changes once HR decides.

**How to read it:**
- **Current behaviour** is a fact about the code. It is not an approved policy unless the status column says **Confirmed by HR**.
- **MIS technical recommendation** is MIS's view on which option is simplest to run and safest for data integrity. **It is not HR policy** and has not been approved by anyone. HR may choose differently.
- **Switch** names a configuration setting that is off by default. Turning a switch on puts an HR decision into effect. It needs no code change, but should not happen without the decision being recorded here.
- Every item below is **Open** unless marked otherwise. No item has been confirmed by HR at the time of writing.

Related documents: [Scoring specification](scoring-specification.md#hr-questions) (Q1-Q12 in full), [Workflow control matrix](workflow-control-matrix.md#policy-decisions-needed), [HR correction workflow](hr-correction-workflow.md).

## Batch 8C grouping

This register remains the principal business-decision document for Batch 8C. The detailed tables below are unchanged. Duplicate questions are one decision:

| Group | Decision ids | Notes |
| --- | --- | --- |
| Appraisal templates and competency weights | B6-2, B6-14, W3 / Q2 | Q2 and W3 are the same scoring question |
| Scoring methodology | Q1, Q3, Q4, Q5, Q6, Q7, Q8, Q9, Q11, Q12, B6-6, B6-8, B6-9 | Current rules stay in force until HR decides |
| Management classification | W8 / Q10 | Q10 and W8 are the same backfill decision |
| Employee and supervisor agreement | B6-1, W4, W5, W7 | Unapproved switches stay off |
| Delegation | W1 | `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED` stays off |
| Workplan amendments | W4 | Reopen planning remains the only amendment route |
| Departing employees | W2, B7-2, B6-7 | B7-2 is decided with W2. Cancellation stays off |
| Electronic signatures | W9, B6-10 | Preview needs no policy. Signer routing needs confirmation |
| Disputes and HR corrections | B6-3, B6-4 | Return of a signed appraisal stays off until B6-3 |
| Finalization requirements | W10, B6-11 | Completion remains HR-only |
| Development and 360 feedback | B6-13, B6-15 | 360 stays outside the scored appraisal |
| Operational configuration | B7-1, B7-3, B7-N1, B7-4, B8A-1, W6, B6-5, B6-12 | Session lifetime BC-15 is in the production configuration note |

Each decision still needs: the plain-language question, current behaviour, recommended option, consequence, configuration dependency, and approval owner. Until an item is recorded in the decision log, its switch stays off. HR leadership is the approval owner for every item. MIS implements only after that record exists.

## Decisions blocking production for some records

| Id | Decision | Why it blocks |
| --- | --- | --- |
| Q2 / W3 | Scoring when a section has nothing to rate (usually no technical competency) | Those appraisals have no official score and cannot be sent for signature. Pre-flight D20 counts them |
| B6-3 | Returning a signed appraisal to the supervisor | Without it, an appraisal with a wrong signed assessment can be held (correction recorded), but not corrected inside the system |
| Q10 / W8 | Management track for appraisals approved before 0082 | The backfill that freezes their track cannot be run without the rule and an approver |

## A. Workplan planning and agreement

| Id | Question | Current behaviour | Options | MIS technical recommendation (not HR policy) | Switch or setting |
| --- | --- | --- | --- | --- | --- |
| B6-1 | May the person submitting a workplan record their agreement at the same time, so only the other party still approves? | Off. Submitting approves nothing; both parties approve separately afterwards. Both approvals are always tied to the same plan revision and cleared when the plan is returned | (a) keep two separate steps; (b) allow explicit agreement at submission (a checkbox, never automatic), with the other party's approval still required | (b): it removes one return trip per plan and keeps two explicit approvals of the same revision. Tested end to end (E2E-01b) | `WORKPLAN_SUBMIT_APPROVAL_ENABLED` |
| B6-2 | What default weights should the core, productivity and leadership factors carry? | HR maintains each factor's default in HR Administration → Competencies, and every new appraisal starts from them. The seeded defaults total **core 0, productivity 70, leadership 135**, so every employee has to type weights before submitting | HR sets defaults that total 100 per section, or decides that weights are always set per person | MIS has **not** invented defaults. If HR sets totals of 100, an employee who accepts them only presses Save (about 5-10 fewer entries per section) | HR Administration data. No code change |
| W4 | May a workplan be amended after approval without full re-approval? | No. Amendment means HR reopens planning; both parties approve again | Full re-approval; light-touch amendment; none after a date | No recommendation: a light-touch path needs its own audit and scoring rules | None |
| W2 | When may an appraisal be cancelled, and by whom? | Off. Cancellation is implemented (reason, HR only, never with an open agreement, nothing deleted) | Never; HR only for leavers and transfers; others | HR only, with a reason, limited to leavers and transfers | `APPRAISAL_CANCELLATION_ENABLED` |
| W7 | Who creates an appraisal for someone with no supervisor in HRMIS (for example the most senior roles)? | HR creates it; it is listed as an exception and cannot be submitted until a supervisor is assigned | Named HR officer; the Board secretary; excluded from the scheme | No recommendation | None |

## B. Technical competencies and management classification

| Id | Question | Current behaviour | Options | MIS technical recommendation (not HR policy) |
| --- | --- | --- | --- | --- |
| W3 / Q2 | Are some roles exempt from technical competencies? If so, how is the section scored? | Not exempt. Submission and a scored Mid-Year refuse an appraisal without one; an annual appraisal without one has no official score | Exempt and reweight; exempt with fixed points; always required | Always required unless HR names the exempt roles. Reweighting changes every exempt person's score and needs Q1 settled first |
| B6-14 | Should HR maintain a library of technical competencies by role or division? | Each employee types the name and level of every technical competency | Free text (today); an HR-maintained library with free text as a fallback | A library would cut typing and improve consistency, but it is new functionality and needs HR to own the content. Not built |
| W8 / Q10 | Confirm the management-track rule (has direct reports in HRMIS) and its freeze point (workplan approval). For appraisals approved before 0082: which evidence decides, and who approves ambiguous cases? | As stated; read-only backfill preview only; nothing written | Confirm; a different rule (for example grade-based) | Confirm the rule. Let one HR officer approve the backfill list from the preview |

## C. Scoring (detail in the scoring specification)

None of these is approved policy. The system applies the current rule shown until HR decides.

| Id | Question (short) | Current rule |
| --- | --- | --- |
| Q1 | Is the 20% floor policy, and does it apply to competency sections? | Assessed sections below 20% earn 20% of their weight |
| Q2 | Scoring when a section has nothing to rate | No official score; sign-off refused |
| Q3 | Weights that do not total 100 on older records | Weighted average, flagged |
| Q4 | Grade thresholds and labels | A ≥ 95, B ≥ 90, C ≥ 80, D ≥ 70 |
| Q5 | At Mid-Year, does the employee's result stand in for a missing supervisor result? | Yes at Mid-Year, never at year end |
| Q6 | KPI caps and the DATE lateness slope | No credit above 100%; DATE loses 100 ÷ 90 points per day late, minimum 20 |
| Q7 | A DATE objective that was never completed | No result until a date is entered; sign-off blocked |
| Q8 | Legacy letter codes A-E | Scored with the 0003 factors |
| Q9 | Rating labels 1-10 | As in migration 0054 |
| Q10 | Management track backfill | See section B |
| Q11 | Legacy competency rows with no weights | Equal weighting |
| Q12 | Section achievement rounded to a whole percent before points | As in the Excel workbook |
| B6-6 | Should the Mid-Year Review show a grade letter and band (for example "78.5 · Grade D", "Below Expectations"), or only the score? | Shows both, using the annual thresholds (Q4) | — |

## D. Mid-Year and the final review

| Id | Question | Current behaviour | Options | MIS technical recommendation (not HR policy) |
| --- | --- | --- | --- | --- |
| B6-5 | When may an employee start the final self-assessment? | When the cycle requires a Mid-Year, only after it is complete. The button is now disabled with the reason shown. Otherwise, at any time after the workplan is approved | Any time; only within a year-end window set on the cycle | A cycle-level window if HR wants one; the date fields exist for Mid-Year and could be mirrored |
| B6-8 | May employees copy their Mid-Year figures and ratings into the final self-assessment as a starting point? | Yes, implemented: an explicit preview and confirm per section. It fills blank fields only, is labelled "not verified annual results", stays editable, and is never applied automatically or to the supervisor's fields | Allow (today); remove | Allow. It reuses the employee's own earlier entries and changes no scoring rule. Listed so HR can confirm |
| W5 | Should a supervisor be able to return a self-assessment to the employee? What happens to supervisor work? | No. The employee can recall before any supervisor work | Allow with supervisor work kept; allow with it cleared; no | No recommendation |

## E. Supervisor assessment and sign-off

| Id | Question | Current behaviour | Options | MIS technical recommendation (not HR policy) |
| --- | --- | --- | --- | --- |
| B6-9 | Does "Accept all" satisfy the rule that the supervisor verifies every KPI result? | Implemented. A preview lists every objective's figure; confirming records ACCEPTED per objective with the same audit fields as accepting one row; objectives the supervisor has changed, or without a usable employee figure, are listed and left for the supervisor | Confirm; per-row acceptance only | Confirm. The record is identical to per-row acceptance and the supervisor sees every figure first |
| W9 | Confirm the head of department as the final signer, and that application roles no longer change signer routing | Employee → supervisor → HRMIS head of department; a supervisor who is the head of department signs once | Confirm; add HR as a signer; other | Confirm |
| B6-10 | Should the signed PDF be previewable before it is sent for signature? | Batch 7 added a preview of the document that would be sent. It is generated from the current assessment, is not stored or sent, and is refused if the assessment changes while it is prepared | Preview; no preview | Keep the preview. It needs no policy |
| W1 | Delegation: may a delegate approve the workplan, send or cancel e-signature, or save HR recommendations? | Delegation is off. When on, a delegate never signs, approves or finalises | As listed | Keep it off until HR needs it; when needed, allow data entry only |

## F. HR review, correction and finalisation

| Id | Question | Current behaviour | Options | MIS technical recommendation (not HR policy) | Switch |
| --- | --- | --- | --- | --- | --- |
| B6-3 | May HR return a **signed** appraisal to the supervisor for correction? | Off. HR can record a correction, which blocks completion, but cannot re-open the appraisal | Allow for assessment and signature issues (implemented, tested); never | Allow, limited to those two types, with the controls in the [HR correction workflow](hr-correction-workflow.md) | `HR_RETURN_FOR_CORRECTION_ENABLED` |
| B6-4 | Must a different HR officer resolve a correction (four-eyes)? | The same officer may raise and resolve. Both steps are audited | Same officer; a second officer | A second officer only for Assessment and Signature corrections, if staffing allows. Not built |
| W10 | Must HR recommendations be saved before HR can finalise? | Not required; saved recommendations are shown | Required; optional | No recommendation |
| B6-11 | Who completes HR Review, and must completion be confirmed? | HR, never on their own appraisal. A confirmation step now explains that the record becomes final, with an optional completion note recorded in the audit trail; the finalisation checks are unchanged | — | — (informational) |

## G. New joiners, leavers and supervisors

| Id | Question | Current behaviour | Options |
| --- | --- | --- | --- |
| B6-7 | How are mid-cycle joiners treated: eligibility cut-off (for example joined in the last three months), proration of objectives, and notification? | HR creates the appraisal after reviewing the named list (Batch 6 shows names before creating). There is no cut-off, no proration and no notification to the joiner or supervisor | Cut-off date on the cycle; proration rule; notify on creation |
| B6-12 | Should HR be able to search for a supervisor by name when reassigning? | HR picks from a list. Assignment rules (reason, audit, refusal during signing) are unchanged | Search; list (today). This is usability, not policy |
| W6 | Does any system administrator need routine access to appraisal content? | No. Dashboard figures, organisation appraisal lists, report drill-downs, score insights, and 360 results require the HR role | Yes for named roles; no |

## H. 360 feedback, development and AI

| Id | Question | Current behaviour | MIS technical recommendation (not HR policy) |
| --- | --- | --- | --- |
| B6-13 | Confirm that 360 feedback and development profiles stay separate from the scored appraisal | They do. No 360 result reaches any score. Development and 360 have their own menus | Confirm |
| B6-15 | Should AI features be used in the appraisal (for example drafting achievements)? | No paid AI was added. An existing AI-assisted achievement summary is written but not read by any screen | Retire the unread path, or decide its purpose before any further AI use |

## I. Reporting and operations (Batch 7)

| Id | Question | Current behaviour | MIS technical recommendation (not HR policy) |
| --- | --- | --- | --- |
| B7-1 | Should performance reports rank people or divisions, or show promotion readiness? | No. Analytics shows grade counts for one cycle. Rankings and the promotion-readiness list were removed | Keep reports unranked unless HR defines a purpose and the rules |
| B7-2 | What happens to a leaver's open appraisal? | It stays open and is listed. Nothing is cancelled automatically | Decide with W2 (cancellation) |
| B7-3 | May HR extend a cycle's dates after it opens? | Dates cannot be changed after the cycle is created. No extension control was added | Decide before any extension control is built. A change must not clear recorded approvals |
| B7-N1 | Should employees receive an email when their appraisal is completed? | In-app notification only | Decide. An email would link to the appraisal and carry no score |
| B7-4 | `/hr/review` (HR recommendation decisions) | The page lists appraisals in HR Review and shows completed records read-only. HR can record a decision only in HR Review, and not on their own appraisal. The recommendation rules themselves are still unconfirmed | Confirm the rules, then decide whether the page stays |
| B8A-1 | May informal check-ins still be edited after the appraisal leaves In progress? | Yes, as monitoring notes. They cannot be edited after the appraisal is Complete or Cancelled, and those edits are audited. They do not change approved objectives, Mid-Year snapshots, or official scores | Keep later-stage monitoring; lock informal edits when the appraisal leaves In progress |

## Record of decisions

When HR decides an item, record it here with the date and approver, then update the switch or configuration named above. Code that depends on a switch reads it at runtime; no redeploy is needed for environment-variable changes beyond the usual Vercel restart.

| Id | Decision | Approved by | Date | Applied (switch or configuration, by whom) |
| --- | --- | --- | --- | --- |
| | | | | |
