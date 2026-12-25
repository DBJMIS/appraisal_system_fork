import { redirect } from "next/navigation";
import { getCurrentUser, isPlaceholderUser } from "@/lib/auth";
import { isHrOrAdmin } from "@/lib/route-guards";

export default async function AchieveItLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user || isPlaceholderUser(user) || !isHrOrAdmin(user)) {
    redirect("/dashboard");
  }
  return <>{children}</>;
}
