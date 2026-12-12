import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import type { AccountOverview } from "@bizfinder/shared/types";
import { EmailText } from "@/components/auth/email-text";
import { Brand } from "@/components/layout/brand";
import { getMe } from "@/lib/access";
import { api } from "@/lib/api";
import { NewPasswordForm } from "./new-password-form";

export const metadata: Metadata = { title: "Choose your password", robots: { index: false } };

const safePath = (path: string | undefined) => (path && path.startsWith("/") && !path.startsWith("//") ? path : "/admin");

/**
 * Someone who signed in with a temporary password from an administrator chooses their own here before
 * anything else in the console opens (the console sends them here, and the API refuses its data until then).
 */
export default async function NewPasswordPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safePath((await searchParams).next);
  const me = await getMe();
  if (!me.mustChangePassword) redirect(next);
  const { passwordMinLength } = await api<AccountOverview>("/api/auth/me/account", { auth: true });
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="px-5 pt-5 sm:px-8 sm:pt-7">
        <Brand />
      </header>
      <main className="flex flex-1 justify-center px-4 pb-16 pt-10 sm:items-center sm:pt-6">
        <div className="w-full max-w-sm animate-[fade-up_0.6s_var(--ease-out)_both]">
          <span className="grid size-11 place-items-center rounded-2xl bg-primary-soft text-primary-ink"><KeyRound className="size-5" aria-hidden /></span>
          <h1 className="mt-4 text-[26px] font-semibold leading-tight tracking-tight">Choose your own password</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            You signed in as <EmailText email={me.email} className="font-medium text-foreground" /> with a temporary password from an administrator.
            Choose your own to open the console.
          </p>
          <NewPasswordForm next={next} minLength={passwordMinLength} />
        </div>
      </main>
    </div>
  );
}
