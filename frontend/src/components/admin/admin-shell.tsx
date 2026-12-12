"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DropdownMenu } from "radix-ui";
import {
  Activity, ArrowUpRight, BarChart3, Database, ExternalLink, FileText, Globe, Inbox, KeyRound, LayoutDashboard, LogOut, MapPin, Menu, ScrollText,
  Settings, ShieldCheck, Upload, UserRound, Users,
} from "lucide-react";
import { ROLE_LABELS } from "@bizfinder/shared/constants";
import { canAny, SETTINGS_PERMISSIONS, type Permission } from "@bizfinder/shared/permissions";
import type { SessionUser } from "@bizfinder/shared/types";
import { BrandMark } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useBranding, useMe, useSetMe } from "@/components/live/live-provider";
import { PrintLetterhead } from "@/components/print/print-document";
import { Sheet } from "@/components/ui/dialog";
import { Avatar } from "@/components/ui/avatar";
import { PasswordDialog } from "./password-dialog";
import { send } from "@/lib/client";
import { live } from "@/lib/live";
import { cn } from "@/lib/utils";

/** A sidebar link, shown when the role holds any of `perm` (or to everyone signed in, with no `perm`). */
type NavItem = { href: string; label: string; icon: typeof Activity; perm?: Permission[]; badge?: number; exact?: boolean };

const ACCOUNT = "/admin/settings/account";

/**
 * The console frame: sidebar, header and account menu. Your name and photo and the site's
 * name and logo come from the live store, so changes show at once in every open tab.
 */
export function AdminShell({ user: initialUser, counts, children }: {
  user: SessionUser; counts: { corrections: number }; children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { siteName } = useBranding();
  const user = useMe(initialUser) ?? initialUser;
  const setMe = useSetMe();
  const [menu, setMenu] = useState(false);
  // A temporary password set by an administrator, in a session started with Google (a password sign-in is
  // sent to /login/new-password first); otherwise passwords change in My account.
  const [pw, setPw] = useState(initialUser.mustChangePassword);

  // Each role sees only the pages its work needs (shared/permissions decides; the API enforces it).
  const groups: { title: string; items: NavItem[] }[] = [
    { title: "Overview", items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard, perm: ["dashboard.view"], exact: true }] },
    { title: "Data", items: [
      { href: "/admin/places", label: "Places", icon: MapPin, perm: ["pois.viewAll"] },
      { href: "/admin/imports", label: "Imports", icon: Upload, perm: ["imports.manage"] },
      { href: "/admin/sources", label: "Sources & versions", icon: Database, perm: ["sources.view"] },
    ] },
    { title: "Quality", items: [
      { href: "/admin/quality", label: "Data quality", icon: ShieldCheck, perm: ["quality.view"] },
      { href: "/admin/corrections", label: "Corrections", icon: Inbox, perm: ["corrections.review"], badge: counts.corrections },
    ] },
    { title: "Analysis", items: [
      { href: "/admin/analytics", label: "Analytics", icon: BarChart3, perm: ["analytics.view"] },
      { href: "/admin/reports", label: "Reports & exports", icon: FileText, perm: ["analytics.view"] },
    ] },
    { title: "Administration", items: [
      { href: "/admin/users", label: "Users & roles", icon: Users, perm: ["users.manage"] },
      { href: "/admin/audit", label: "Audit log", icon: ScrollText, perm: ["audit.view"] },
      { href: "/admin/settings", label: "Settings", icon: Settings, perm: SETTINGS_PERMISSIONS },
    ] },
    { title: "You", items: [{ href: ACCOUNT, label: "My account", icon: UserRound, exact: true }] },
  ];
  const isActive = (i: NavItem) =>
    i.exact ? pathname === i.href : pathname.startsWith(i.href) && !(i.href === "/admin/settings" && pathname.startsWith(ACCOUNT));

  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the phone menu after navigating
  useEffect(() => setMenu(false), [pathname]);

  const signOut = async () => {
    await send("/api/auth/logout", "POST").catch(() => {});
    setMe(null);
    live.announce("session_changed");
    live.reconnect();
    router.replace("/login");
    router.refresh();
  };

  const nav = (
    <nav className="flex flex-col gap-6 px-3 py-4">
      {groups.map((g) => {
        const items = g.items.filter((i) => !i.perm || canAny(user.role, ...i.perm));
        if (!items.length) return null;
        return (
          <div key={g.title}>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted/70">{g.title}</p>
            {items.map((i) => {
              const active = isActive(i);
              return (
                <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={cn("group flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors", active ? "bg-white/10 font-medium text-white" : "text-ink-muted hover:bg-white/[0.06] hover:text-white")}>
                  <i.icon className={cn("size-[18px] shrink-0", active ? "text-accent" : "text-ink-muted/80 group-hover:text-white")} strokeWidth={1.8} />
                  <span className="flex-1">{i.label}</span>
                  {!!i.badge && <span className="num rounded-full bg-accent/90 px-1.5 text-[11px] font-semibold text-ink">{i.badge > 999 ? "999+" : i.badge}</span>}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr] print:block">
      <aside data-print="hide" className="sticky top-0 hidden h-dvh flex-col overflow-y-auto bg-ink scrollbar-none lg:flex">
        <Link href="/admin" className="group flex items-center gap-3 px-6 pb-2 pt-6">
          <BrandMark className="size-11 rounded-xl transition-transform duration-500 group-hover:rotate-[-6deg]" />
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-semibold leading-tight text-white">{siteName}</span>
            <span className="block text-[11px] text-ink-muted">Console</span>
          </span>
        </Link>
        {nav}
        <div className="mt-auto p-4">
          <Link href="/" className="flex items-center justify-between rounded-xl border border-white/10 px-3 py-2.5 text-[13px] text-ink-muted transition-colors hover:border-white/20 hover:text-white">
            View public site <ExternalLink className="size-3.5" />
          </Link>
        </div>
      </aside>
      <div className="min-w-0">
        <header data-print="hide" className="glass sticky top-0 z-30 flex h-14 items-center gap-3 border-x-0 border-t-0 px-4 sm:px-6">
          <span aria-hidden className="header-aura" />
          <span aria-hidden className="header-glow" />
          <button type="button" onClick={() => setMenu(true)} className="-ml-2 grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-muted hover:text-foreground lg:hidden" aria-label="Open navigation"><Menu className="size-5" /></button>
          <div className="flex-1" />
          <Link href="/" className="glow-ring hidden h-9 items-center gap-2 rounded-full pl-3 pr-3.5 text-[13px] font-medium text-foreground sm:inline-flex" title="Open the public site">
            <Globe className="size-4 text-primary" /> View portal <ArrowUpRight className="size-3.5 text-subtle" />
          </Link>
          <ThemeToggle />
          <DropdownMenu.Root>
            <DropdownMenu.Trigger className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-surface-muted" aria-label="Your account">
              <Avatar name={user.fullName} src={user.avatarThumbUrl} size={32} />
              <span className="hidden text-left sm:block">
                <span className="block text-[13px] font-medium leading-tight">{user.fullName}</span>
                <span className="block text-[11px] text-subtle">{ROLE_LABELS[user.role]}</span>
              </span>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={8} className="z-50 min-w-60 animate-scale-in rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                <DropdownMenu.Item onSelect={() => router.push(ACCOUNT)} className="mb-1 flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 outline-none data-[highlighted]:bg-surface-muted">
                  <Avatar name={user.fullName} src={user.avatarThumbUrl} size={40} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{user.fullName}</span>
                    <span className="block truncate text-xs text-muted">{user.email}</span>
                  </span>
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-line" />
                <DropdownMenu.Item onSelect={() => router.push(ACCOUNT)} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"><UserRound className="size-4" /> Account settings</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => router.push(`${ACCOUNT}#password`)} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"><KeyRound className="size-4" /> Change password</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => router.push("/")} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"><Globe className="size-4" /> View public portal</DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-line" />
                <DropdownMenu.Item onSelect={() => void signOut()} className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-danger-ink outline-none data-[highlighted]:bg-danger-soft"><LogOut className="size-4" /> Sign out</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:p-0">
          <PrintLetterhead />
          {children}
        </main>
      </div>
      <Sheet open={menu} onOpenChange={setMenu} title="Console" side="left" className="bg-ink text-ink-foreground">{nav}</Sheet>
      <PasswordDialog open={pw} onOpenChange={setPw} forced={user.mustChangePassword} />
    </div>
  );
}
