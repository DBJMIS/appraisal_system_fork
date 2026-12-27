import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { UserAdministrationTable } from "./user-administration-table";

export default async function AdminUsersPage() {
  const user = await getCurrentUser();
  const isHR = user?.roles?.some((r) => r === "hr" || r === "admin") ?? false;
  if (!user || !isHR) {
    redirect("/admin");
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="User administration"
        subtitle="Manage app users: roles, employee links, and active status"
      />
      <UserAdministrationTable />
    </div>
  );
}
