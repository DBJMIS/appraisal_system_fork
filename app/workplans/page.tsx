import { redirect } from "next/navigation";

/** Retired placeholder; workplans are opened from the appraisals list. */
export default function LegacyWorkplansPage() {
  redirect("/appraisals");
}
