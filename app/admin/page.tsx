import { AdminPanel } from "@/components/admin/admin-panel";
import { PageHeader } from "@/components/ui/page-header";

export default function AdminPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <PageHeader
        className="mb-6"
        title="HR Administration"
        subtitle="Configure the appraisal framework: cycles, competencies, rating scales, recommendation rules, and employee sync."
      />
      <AdminPanel />
    </div>
  );
}
