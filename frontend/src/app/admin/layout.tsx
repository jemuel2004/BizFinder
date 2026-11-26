import type { Metadata } from "next";
import { AdminShell } from "@/components/admin/admin-shell";
import { getMe } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata: Metadata = { title: { default: "Console", template: "%s · BizFinder Console" }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [user, counts] = await Promise.all([
    getMe(),
    api<{ corrections: number }>("/api/admin/counts", { auth: true }).catch(() => ({ corrections: 0 })),
  ]);
  return <AdminShell user={user} counts={counts}>{children}</AdminShell>;
}
