import { redirect } from "next/navigation";

/**
 * Retired. The page listed workplans with workplans.status = 'submitted', which nothing sets, and approved them
 * through a route that bypassed dual approval. Workplans awaiting approval are on the appraisals list and are
 * approved on the appraisal page.
 */
export default function WorkplanApprovalsPage() {
  redirect("/appraisals");
}
