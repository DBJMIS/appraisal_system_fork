import type { SummaryCalcProps } from "@/lib/summary-calc";

/**
 * Non-management inputs, every item assessed by the supervisor.
 * Expected (supervisor): cc 90/9.0, prod 72/7.2, technical 70/7.0, workplan 82/57.4, total 80.6 (C).
 * Hand calculation: cc (50×0.8 + 50×1.0)/100 = 90%; prod (40×0.9 + 60×0.6)/100 = 72%; technical 0.7 = 70%;
 * workplan (60×90 + 40×70)/100 = 82%. Points: 10×0.90 + 10×0.72 + 10×0.70 + 70×0.82 = 9 + 7.2 + 7 + 57.4 = 80.6.
 */
export const NON_MGMT_INPUT: SummaryCalcProps = {
  workplanItems: [
    { weight: 60, actual_result: 90, employee_result: 95 },
    { weight: 40, actual_result: 70, employee_result: 80 },
  ],
  competencies: [
    { weight: 50, manager_rating: "8", self_rating: "9" },
    { weight: 50, manager_rating: "10", self_rating: "6" },
  ],
  technical: [{ weight: 100, manager_rating: "7", self_rating: "7" }],
  productivity: [
    { weight: 40, manager_rating: "9", self_rating: "9" },
    { weight: 60, manager_rating: "6", self_rating: "8" },
  ],
  leadership: [],
  isManagementTrack: false,
};

/** Management inputs. Expected: leadership 50/5.0, workplan 82/49.2 (weight 60), total 9+7.2+7+5+49.2 = 77.4 (D). */
export const MGMT_INPUT: SummaryCalcProps = {
  ...NON_MGMT_INPUT,
  leadership: [{ weight: 100, manager_rating: "5", self_rating: "7" }],
  isManagementTrack: true,
};
