import { notFound } from "next/navigation";

import { ClientsManager } from "@/components/platform/clients-manager";
import { getPlatformAdminId } from "@/lib/platform/admin";

// Only for the people who run this install. Everyone else gets a 404;
// the API routes check again on every call.
export default async function ClientsPage() {
  if (!(await getPlatformAdminId())) notFound();
  return <ClientsManager />;
}
