import { redirect } from "next/navigation";

/** Retired legacy team review list; team appraisals are listed on the appraisals page. */
export default function LegacyManagerReviewsPage() {
  redirect("/appraisals");
}
