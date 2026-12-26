# HR leadership decision pack

This pack is for HR leadership. It uses the existing decision register in `docs/hr-decisions.md`. No decision below is approved. Current behaviour stays in force until HR records a decision.

MIS recommendations are technical advice only. They are not HR policy.

## Decisions mandatory before rollout

These items affect whether some appraisals can be scored, corrected, or treated consistently at go-live.

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| Technical competency eligibility (W3 / Q2) | An appraisal with no technical competency has no official score and cannot be sent for signature | Some roles may have nothing to rate | Always require a technical competency; exempt named roles and reweight; exempt with fixed points | Always require one, unless HR names the exempt roles | Reweighting changes scores and needs the scoring-floor decision first | Yes, for those records |
| Return of a signed appraisal (B6-3) | HR can record a correction, which holds completion. HR cannot reopen a signed appraisal | A wrong signed assessment cannot be corrected inside the system | Allow return for assessment and signature issues; never allow return | Allow, limited to those two issue types | Without this, HR must agree an outside remedy for signed errors | Yes, for signed corrections |
| Management-track backfill (W8 / Q10) | Track is frozen at workplan approval. Older approved appraisals have no frozen track. Preview only | One current record is past planning with no frozen track | Confirm the direct-report rule; choose a different rule | Confirm the rule and let one HR officer approve the preview | Writing a track without a rule would change scoring | Yes |
| Scoring floor (Q1) | Assessed sections below 20% earn 20% of their weight | This changes low scores, including competency ratings 1 and 2 | Keep the floor; remove it; apply it only to the workplan | Confirm or reject explicitly. Do not leave it informal | Changes official scores | Yes, before official scores are treated as policy |
| Grade thresholds (Q4) | A at 95, B at 90, C at 80, D at 70 | Grades drive the official result | Confirm; change thresholds or labels | Confirm the current thresholds unless HR has a different approved scale | Changes every grade | Yes |
| Required signatories (W9) | Employee, then supervisor, then head of department. A supervisor who is the head signs once | Signature routing must match DBJ practice | Confirm; add HR; other | Confirm the current chain | Wrong routing would invalidate sign-off | Yes |
| Departing employees and cancellation (W2 / B7-2) | A leaver's open appraisal stays open. Cancellation is off | Seven inactive employees currently have open appraisals | Never cancel; HR only for leavers and transfers; wider cancellation | HR only, with a reason, for leavers and transfers | Until decided, records stay open and listed | Yes, for those records |
| Who creates an appraisal with no supervisor (W7) | HR creates it. It cannot be submitted until a supervisor is assigned | Eight open appraisals currently have no supervisor | Named HR officer; another authority; exclude the role | Name the responsible HR officer | Those appraisals cannot proceed | Yes, for those records |

## Appraisal structure

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| Management classification (W8 / Q10) | Management track applies when the employee has direct reports. It freezes at workplan approval | Leadership scoring depends on this rule | Confirm; use grade or another rule | Confirm the current rule | A different rule changes who is scored on leadership | Yes, with the backfill decision |
| Standard competency templates (B6-2) | New appraisals start from HR default weights. Current seeded defaults do not total 100 | Employees must type weights before they can submit | HR sets defaults that total 100; keep weights per person | Set totals of 100 if HR wants less typing | Does not change the scoring method | No |
| Technical competency library (B6-14) | Employees type each technical competency | Consistency varies | Keep free text; add an HR library later | Keep free text for this rollout | A library is new functionality | No |

## Performance assessment

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| Rating scale (Q9) | Ratings 1 to 10, with the current labels | HR should confirm the labels | Confirm; change labels | Confirm | Label changes affect display, not stored history already completed | Yes, as confirmation |
| KPI rules (Q6) | No credit above 100%. A number objective with no target cannot be scored. A late date loses points, with a minimum of 20 | These rules set official KPI results | Confirm; change caps or lateness | Confirm unless HR has a different approved rule | Changes official scores | Yes, as confirmation |
| Incomplete date objectives (Q7) | No result until a date is entered. Sign-off is blocked | Unfinished date objectives stop signature | Keep the block; allow a supervisor judgement | Keep the block | Changing this changes completion rules | Yes, as confirmation |
| Older weights that do not total 100 (Q3) | Scored as a weighted average and flagged | Older records may not total 100 | Keep weighted average; refuse the score | Keep the current rule for older records | Refusal would block those records | No, if HR accepts the current rule |
| Legacy letter codes (Q8) | Older A-E codes still score with the existing factors | Historical records may still show them | Confirm; retire from new entry | Confirm for history | Affects historical scoring only | No |
| Unweighted legacy competencies (Q11) | Equal weighting | Older rows may have no weights | Confirm equal weighting; refuse | Confirm | Affects older records | No |
| Rounding (Q12) | Section achievement is rounded to a whole percent before points | Small rounding differences | Confirm; keep more decimal places | Confirm the current rule | Changes displayed and stored points | Yes, as confirmation |
| Mid-Year fallback (Q5) | At Mid-Year, the employee's result stands in if the supervisor has not entered one. Year-end never does this | Mid-Year and year-end differ | Keep; require supervisor results at Mid-Year | Keep, and confirm | Changes Mid-Year scores only | No |
| Mid-Year grade display (B6-6) | Mid-Year shows a score and a grade using the annual thresholds | HR may want a score only | Show both; show the score only | Confirm the current display | Display only | No |
| Carry-forward (B6-8) | Employees may copy Mid-Year figures into blank self-assessment fields after preview. Supervisor fields are untouched | HR should confirm this convenience | Allow; remove | Allow | Changes employee data entry only | No |
| Accept all (B6-9) | Supervisor can accept every eligible KPI after a preview | HR should confirm this equals accepting each row | Confirm; require row-by-row only | Confirm | Audit record is the same as accepting one row | No |

## Workflow and responsibilities

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| Agreement at submission (B6-1) | Off. Submit and approve are separate. Both parties approve the same revision | One extra step | Keep two steps; allow an explicit tick at submission | Allow the explicit tick | Does not remove the other party's approval | No |
| Workplan amendment (W4) | After approval, HR reopens planning and both parties approve again | Mid-year changes need a route | Full re-approval; lighter amendment; no change after a date | Keep full re-approval until HR defines another route | A lighter route needs its own rules | No |
| Self-assessment start (B6-5) | If the cycle requires Mid-Year, self-assessment starts only after Mid-Year is complete | HR may want a year-end window | Any time after Mid-Year; a cycle window | A cycle window only if HR wants one | Date control is not built | No |
| Return of self-assessment (W5) | Employee may recall before supervisor work. Supervisor cannot return it | Supervisor may find the submission incomplete | Allow return and keep supervisor work; allow return and clear it; do not allow | No recommendation | A return path is not built | No |
| Delegation (W1) | Off. A stored delegation grants no access | Supervisors may need a delegate later | Keep off; allow data entry only | Keep off until HR needs it | A delegate never approves, signs, or finalises | No |
| Supervisor reassignment | HR can reassign with a reason. Not allowed during signature | Ordinary operational control | Confirm current control | Confirm | Already available | No |
| Mid-cycle joiners (B6-7) | HR creates the appraisal from a named list. No cut-off or proration | Joiners may need a different rule | Cut-off; proration; notify on creation | Decide before the first live cycle if joiners are in scope | Changes who is appraised | Yes, if joiners will be included immediately |
| Informal check-ins after In Progress (B8A-1) | Informal notes can still be edited until Complete or Cancelled | Monitoring versus a locked record | Keep later monitoring; lock when leaving In Progress | Confirm the preferred rule | Does not change official scores | No |

## Finalization and governance

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| Four-eyes correction (B6-4) | The same HR officer may raise and resolve a correction | Higher-risk corrections may need a second officer | Same officer; second officer for assessment and signature | Second officer if staffing allows | Second-officer control is not built | No |
| HR recommendations before completion (W10) | Recommendations are optional | HR may want them mandatory | Required; optional | No recommendation | Making them required would block completion until saved | No, unless HR requires them |
| Completion confirmation (B6-11) | HR completes, never on their own appraisal, with a confirmation step | Informational | Confirm | Confirm | Already in place | No |
| Administrator access (W6) | A system administrator without HR cannot open appraisal content | Technical staff versus HR confidentiality | No routine access; named exceptions | No routine access | Already enforced in the application | Yes, as confirmation |
| Historical records | Completed appraisals keep the stored official score. Later rule changes do not recalculate them | History must stay stable | Confirm | Confirm | Recalculation is not available | Yes, as confirmation |
| Signed PDF preview (B6-10) | Supervisor can preview the document before sending. Preview is not stored or sent | Usability | Keep; remove | Keep | No policy change required | No |

## Development and feedback

| Decision | Current behaviour | Business issue | Options | MIS recommendation | Consequence | Prevents rollout? |
| --- | --- | --- | --- | --- | --- | --- |
| 360 and development kept separate (B6-13) | No 360 result enters the official score | Confirm scope | Confirm; later link to scoring | Confirm separation | Linking would be a new scoring design | Yes, as confirmation |
| Anonymity | Peer and direct-report 360 results appear only when at least two responses exist | Protect reviewer identity | Confirm the current threshold | Confirm | Already implemented | No |
| AI drafting (B6-15) | No paid AI was added. An unused achievement summary path remains | Whether AI belongs in appraisal | Retire; define a purpose first | Do not expand AI in this rollout | No scoring effect | No |

## Operational items that do not change the appraisal score

| Decision | Current behaviour | MIS recommendation | Prevents rollout? |
| --- | --- | --- | --- |
| Unranked reports (B7-1) | Analytics shows grade counts. Rankings were removed | Keep unranked unless HR defines a purpose | No |
| Cycle date extension (B7-3) | Dates cannot be changed after the cycle is created | Decide before any extension control is built | No |
| Completion email (B7-N1) | In-app notice only | Decide later. An email would carry no score | No |
| HR recommendation page (B7-4) | HR can record a recommendation only in HR Review | Confirm the recommendation rules | No |
| Supervisor search (B6-12) | HR picks from a list | Usability only | No |

## How HR records a decision

Record the decision, approver, and date in `docs/hr-decisions.md`. Do not ask MIS to turn on a switch until that record exists. Until then, the conservative current behaviour remains.
