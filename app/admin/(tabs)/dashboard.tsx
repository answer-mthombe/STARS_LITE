
import {
  ScreenShell,
  SectionHeader,
} from "@/components/ui";

import { RoleQuickNav } from "@/components/navigation/RoleQuickNav";
import { useRoleGuard } from "@/hooks/useRoleGuard";

export default function AdminDashboardScreen() {
  useRoleGuard("admin");

  return (
    <ScreenShell
      title="Admin Dashboard"
      subtitle="Manage university operations"
      scroll
    >
      <SectionHeader title="Administration" />

      <RoleQuickNav
        role="admin"
        title="Manage your institution"
      />
    </ScreenShell>
  );
}
