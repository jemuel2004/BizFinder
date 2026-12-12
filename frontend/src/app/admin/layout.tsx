import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import { getMe } from "@/lib/access";
import { api } from "@/lib/api";

export const metadata: Metadata = { title: { default: "Console", template: "%s · BizFinder Console" }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [user, counts] = await Promise.all([
    getMe(),
    api<{ corrections: number }>("/api/admin/counts", { auth: true }).catch(() => ({ corrections: 0 })),
  ]);
  // A temporary password from an administrator: the person chooses their own before anything else opens
  // (the API refuses the console's data until then, too). Google sign-ins don't use that password.
  if (user.mustChangePassword && user.signInMethod !== "google") {
    const here = (await headers()).get("x-pathname") ?? "/admin";
    redirect(`/login/new-password?next=${encodeURIComponent(here)}`);
  }
  return <AdminShell user={user} counts={counts}>{children}</AdminShell>;
}
