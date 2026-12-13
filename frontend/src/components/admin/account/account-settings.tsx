"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Camera, Cookie, Eye, EyeOff, History, KeyRound, LockKeyhole, LogIn, LogOut, Mail, MailCheck, MailWarning, Monitor, MonitorX, Pencil, ShieldCheck, ShieldOff,
  Smartphone, Trash2, Unlink, UserRound, X,
} from "lucide-react";
import { toast } from "sonner";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@bizfinder/shared/constants";
import { describeUserAgent, formatDate, formatRelative } from "@bizfinder/shared/format";
import { can } from "@bizfinder/shared/permissions";
import type { AccountActivity, AccountOverview, AccountSession, EmailCodeStep, SessionUser } from "@bizfinder/shared/types";
import { EmailCodeForm, timed, type TimedStep } from "@/components/auth/email-code-form";
import { EmailText } from "@/components/auth/email-text";
import { GoogleMark } from "@/components/auth/google-mark";
import { CookieChoiceText, CookieSettingsButton } from "@/components/layout/cookie-consent";
import { useMe, useSetMe } from "@/components/live/live-provider";
import { CROP_PRESETS, ImageCropDialog, useImagePicker } from "@/components/media/image-crop-dialog";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/bits";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { act, ClientError, getJson, send, uploadImage } from "@/lib/client";
import { live } from "@/lib/live";
import { cn } from "@/lib/utils";

/**
 * Settings → My account. Every staff member manages their own profile, sign-in email, password,
 * Google sign-in and signed-in devices here. Changes show at once in the console header and in
 * other open tabs (live updates).
 */

const GOOGLE_NOTICES: Record<string, { ok: boolean; title: string; text?: string }> = {
  linked: { ok: true, title: "Google account connected", text: "Next time, use “Continue with Google” on the sign-in page." },
  cancelled: { ok: false, title: "Connecting Google was cancelled" },
  taken: { ok: false, title: "That Google account is already connected", text: "It belongs to another staff account. Choose a different Google account." },
  session: { ok: false, title: "Your session changed while connecting", text: "Please try again." },
  state: { ok: false, title: "Google sign-in couldn't be completed", text: "It was opened in another browser or tab. Please try again." },
  expired: { ok: false, title: "Google sign-in took too long", text: "Please try again." },
  google: { ok: false, title: "Google didn't accept the request", text: "Check the setup in Accounts & security, or try again." },
  token: { ok: false, title: "Google's answer couldn't be verified", text: "Please try again." },
  off: { ok: false, title: "Sign-in with Google is turned off" },
};

export function AccountSettings({ initial, notice }: { initial: AccountOverview; notice: string | null }) {
  const [data, setData] = useState(initial);
  const me = useMe(initial.user) ?? initial.user;
  const setMe = useSetMe();

  const reload = useCallback(async () => {
    try {
      setData(await getJson<AccountOverview>("/api/auth/me/account"));
    } catch {
      // offline: keep what is shown
    }
  }, []);

  const updateUser = (u: SessionUser) => {
    setMe(u);
    setData((d) => ({ ...d, user: u }));
    live.announce("user_changed", { id: u.id });
  };

  // Changes made in another tab, or by an administrator in Users & roles
  useEffect(() => live.subscribe((e) => {
    if (e.type === "user_changed" && e.data.id === initial.user.id) void reload();
  }), [initial.user.id, reload]);

  // Back from Google
  useEffect(() => {
    if (!notice) return;
    const n = GOOGLE_NOTICES[notice] ?? GOOGLE_NOTICES.google;
    if (n.ok) toast.success(n.title, { description: n.text });
    else toast.error(n.title, { description: n.text });
    const url = new URL(window.location.href);
    url.searchParams.delete("google");
    window.history.replaceState(null, "", `${url.pathname}${url.search}#google`);
    document.getElementById("google")?.scrollIntoView({ block: "center" });
  }, [notice]);

  return (
    <div className="space-y-5">
      <ProfileHeader data={data} me={me} onUser={updateUser} />

      <nav aria-label="On this page" className="flex flex-wrap gap-1.5">
        {[["profile", "Profile"], ["email", "Email"], ["password", "Password"], ["two-step", "Two-step sign-in"], ["google", "Google sign-in"], ["sessions", "Devices"], ["cookies", "Cookies"], ["activity", "Activity"]].map(([id, label]) => (
          <a key={id} href={`#${id}`} className="inline-flex min-h-8 items-center rounded-full border border-line bg-surface px-3 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-foreground pointer-coarse:min-h-10 pointer-coarse:px-3.5">{label}</a>
        ))}
      </nav>

      <Section id="profile" icon={<UserRound />} title="Profile" description="Your name as other staff see it in the console and the audit log.">
        <NameForm me={me} onUser={updateUser} />
      </Section>

      <Section id="email" icon={<Mail />} title="Email address" description="You sign in with this address.">
        <EmailForm me={me} onUser={updateUser} />
      </Section>

      <Section
        id="password"
        icon={<KeyRound />}
        title="Password"
        description={data.passwordChangedAt ? `Last changed ${formatRelative(data.passwordChangedAt)}.` : "You haven't changed your password yet."}
      >
        <PasswordForm min={data.passwordMinLength} onDone={reload} />
      </Section>

      <Section
        id="two-step"
        icon={data.twoStep.enabled ? <ShieldCheck /> : <ShieldOff />}
        title="Two-step sign-in"
        description="A code sent by email, on top of your password."
      >
        <TwoStep data={data} email={me.email} isAdmin={can(me.role, "settings.manage")} />
      </Section>

      <Section
        id="google"
        icon={<span className="grid size-9 place-items-center rounded-xl border border-line bg-white"><GoogleMark /></span>}
        bare
        title="Sign in with Google"
        description="Use your Google account instead of typing your password."
      >
        <GoogleConnect data={data} isAdmin={can(me.role, "settings.manage")} onChange={reload} />
      </Section>

      <Section
        id="sessions"
        icon={<Monitor />}
        title="Where you're signed in"
        description="Browsers and devices that are signed in to your account right now."
        action={data.sessions.length > 1 ? <SignOutOthers count={data.sessions.length - 1} onDone={reload} /> : null}
      >
        <SessionList sessions={data.sessions} onChange={reload} />
      </Section>

      <Section
        id="cookies"
        icon={<Cookie />}
        title="Cookies on this device"
        description="Which cookies this site may keep in this browser. Each browser asks once."
        action={<CookieSettingsButton className={buttonClass("secondary", "sm")}><Cookie />Cookie settings</CookieSettingsButton>}
      >
        <p className="text-sm leading-relaxed text-muted">
          <CookieChoiceText />{" "}
          <Link href="/cookies" className="link">Cookie policy</Link>
        </p>
      </Section>

      <Section id="activity" icon={<History />} title="Recent activity" description="Sign-ins and changes to your account. The full history is in the audit log.">
        <ActivityList items={data.activity} />
      </Section>
    </div>
  );
}

// --- Layout -------------------------------------------------------------------------------------

function Section({ id, icon, bare, title, description, action, children }: {
  id: string; icon: React.ReactNode; bare?: boolean; title: string; description: React.ReactNode; action?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section id={id} className="card scroll-mt-24 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {bare ? icon : <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-ink [&_svg]:size-[18px]">{icon}</span>}
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold leading-tight">{title}</h3>
            <p className="mt-0.5 text-[13px] text-muted">{description}</p>
          </div>
        </div>
        {action}
      </div>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}

// --- Profile ------------------------------------------------------------------------------------

function ProfileHeader({ data, me, onUser }: { data: AccountOverview; me: SessionUser; onUser: (u: SessionUser) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [viewing, setViewing] = useState(false);
  const pick = useImagePicker(setFile);

  const savePhoto = async (image: Blob) => {
    const next = await uploadImage<SessionUser>("/api/auth/me/avatar", image);
    onUser(next);
    setFile(null);
    toast.success("Profile photo updated");
  };
  const removePhoto = async () => {
    const next = await act(() => send<SessionUser>("/api/auth/me/avatar", "DELETE"), { success: "Profile photo removed" });
    if (next) onUser(next);
  };

  const facts = [
    { label: "Member since", value: formatDate(data.createdAt) },
    { label: "Last sign-in", value: data.lastLoginAt ? formatRelative(data.lastLoginAt) : "Never" },
    { label: "Signed in on", value: `${data.sessions.length} device${data.sessions.length === 1 ? "" : "s"}` },
    { label: "Google sign-in", value: data.google.email ? "Connected" : "Not connected" },
  ];

  return (
    <div className="card overflow-hidden">
      <div aria-hidden className="relative h-24 overflow-hidden bg-[linear-gradient(115deg,#1637b0_0%,#2a63df_45%,#6e3678_80%,#f0a50f_120%)]">
        <div className="hero-grid absolute inset-0 opacity-70" />
        <div className="absolute -right-10 -top-16 size-52 rounded-full bg-[#ffd35a]/25 blur-3xl" />
      </div>
      <div className="flex flex-col gap-5 px-5 pb-5 sm:flex-row sm:items-end">
        <button
          type="button"
          onClick={() => (me.avatarUrl ? setViewing(true) : pick())}
          className="group relative -mt-12 self-start rounded-full outline-offset-4 transition-transform duration-300 hover:scale-[1.03]"
          aria-label={me.avatarUrl ? "View your photo" : "Add a photo"}
        >
          <span className="absolute -inset-1.5 rounded-full bg-gradient-to-tr from-[#f0a50f] via-[#e03131] to-[#3b66f5]" aria-hidden />
          <span className="relative block rounded-full bg-surface p-1">
            <Avatar name={me.fullName} src={me.avatarThumbUrl} srcLarge={me.avatarUrl} size={104} />
          </span>
          {!me.avatarUrl && (
            <span className="absolute inset-1.5 grid place-items-center rounded-full bg-black/35 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <Camera className="size-6" />
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-xl font-semibold tracking-tight">{me.fullName}</h3>
            <Badge tone="primary">{ROLE_LABELS[me.role]}</Badge>
          </div>
          <p className="mt-0.5 truncate text-sm text-muted">{me.email}</p>
          <p className="mt-1 text-xs text-subtle">{ROLE_DESCRIPTIONS[me.role]}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="sm" onClick={pick}><Camera /> {me.avatarUrl ? "Change photo" : "Add a photo"}</Button>
          {me.avatarUrl && <Button variant="ghost" size="sm" onClick={() => void removePhoto()}><Trash2 /> Remove</Button>}
        </div>
      </div>
      <dl className="grid grid-cols-2 border-t border-line sm:grid-cols-4">
        {facts.map((f, i) => (
          <div key={f.label} className={cn("px-5 py-3", i > 0 && "sm:border-l", i % 2 === 1 && "border-l", i > 1 && "border-t sm:border-t-0", "border-line")}>
            <dt className="text-[11px] font-medium uppercase tracking-wider text-subtle">{f.label}</dt>
            <dd className="mt-0.5 text-sm font-medium">{f.value}</dd>
          </div>
        ))}
      </dl>

      <ImageCropDialog file={file} preset={CROP_PRESETS.avatar} onClose={() => setFile(null)} onSave={savePhoto} />

      {/* Full-size photo, like tapping a profile picture */}
      <AnimatePresence>
        {viewing && me.avatarUrl && (
          <motion.div
            className="fixed inset-0 z-[60] grid place-items-center bg-[#05081a]/80 p-6 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setViewing(false)}
            role="dialog"
            aria-label={`${me.fullName}'s photo`}
          >
            <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: "spring", stiffness: 320, damping: 28 }} className="relative" onClick={(e) => e.stopPropagation()}>
              <Avatar name={me.fullName} src={me.avatarUrl} srcLarge={me.avatarUrl} size={Math.min(360, typeof window === "undefined" ? 360 : window.innerWidth - 64)} className="shadow-2xl ring-4 ring-white/15" />
              <p className="mt-4 text-center text-sm font-medium text-white">{me.fullName}</p>
              <div className="mt-3 flex justify-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => { setViewing(false); pick(); }}><Camera /> Change photo</Button>
              </div>
            </motion.div>
            <button type="button" onClick={() => setViewing(false)} className="absolute right-4 top-4 grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Close">
              <X className="size-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function NameForm({ me, onUser }: { me: SessionUser; onUser: (u: SessionUser) => void }) {
  const [name, setName] = useState(me.fullName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await send<SessionUser>("/api/auth/me", "PATCH", { fullName: trimmed });
      onUser(next);
      toast.success("Name saved");
    } catch (err) {
      setError((err as ClientError).fieldErrors?.fullName ?? (err as ClientError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field label="Full name" error={error} className="w-full sm:max-w-md">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />}</Field>
      <Button type="submit" variant="secondary" loading={busy} disabled={trimmed === me.fullName || trimmed.length < 2} className="self-start sm:self-auto">Save name</Button>
    </form>
  );
}

// --- Email --------------------------------------------------------------------------------------

function EmailForm({ me, onUser }: { me: SessionUser; onUser: (u: SessionUser) => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // With email set up, the new address waits for the code sent to it.
  const [step, setStep] = useState<TimedStep | null>(null);

  // A change that waits for its code (the page was reloaded) continues where it was.
  useEffect(() => {
    let alive = true;
    getJson<{ code: EmailCodeStep | null }>("/api/auth/code")
      .then((r) => {
        if (!alive || r.code?.purpose !== "email") return;
        setStep(timed(r.code));
        setOpen(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const changed = (user: SessionUser) => {
    onUser(user);
    toast.success("Email address changed", { description: `Sign in with ${user.email} from now on.` });
    setOpen(false);
    setStep(null);
    setEmail("");
    setPassword("");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const res = await send<{ ok: true; user: SessionUser; code?: EmailCodeStep }>("/api/auth/me/email", "PATCH", { email, currentPassword: password });
      if (res.code) {
        setStep(timed(res.code));
        setPassword("");
      } else changed(res.user);
    } catch (err) {
      const e2 = err as ClientError;
      setErrors(e2.fieldErrors ?? { _: e2.message });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-muted text-muted"><Mail className="size-[18px]" /></span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{me.email}</p>
            <p className="text-xs text-muted">Used to sign in and shown to administrators</p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Pencil /> Change email</Button>
      </div>
    );
  }
  if (step) {
    return (
      <div className="max-w-md">
        <EmailCodeForm<{ ok: true; user: SessionUser }>
          step={step}
          onStep={setStep}
          onDone={(res) => changed(res.user)}
          onRestart={(err) => {
            setStep(null);
            setErrors(err ? { _: err.message } : {});
          }}
        />
      </div>
    );
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="New email address" error={errors.email}>{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoFocus />}</Field>
        <Field label="Current password" hint="To confirm it's you." error={errors.currentPassword}>{(id) => <PasswordInput id={id} autoComplete="current-password" value={password} onChange={setPassword} />}</Field>
      </div>
      {errors._ && <p className="text-sm text-danger-ink">{errors._}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => { setOpen(false); setErrors({}); }}>Cancel</Button>
        <Button type="submit" loading={busy} disabled={!email || !password}>Save email</Button>
      </div>
    </form>
  );
}

// --- Two-step sign-in ---------------------------------------------------------------------------

/** Whether signing in asks for a code sent by email: turned on by an administrator, for everyone at once. */
function TwoStep({ data, email, isAdmin }: { data: AccountOverview; email: string; isAdmin: boolean }) {
  const { enabled, alerts, emailReachable } = data.twoStep;
  const alertText = alerts ? " You also get an email after every sign-in, so a sign-in by someone else doesn't go unnoticed." : "";
  const [Icon, tone, title, text] = !enabled
    ? [ShieldOff, "bg-surface-muted text-muted", "Off for now", `An administrator hasn't turned on sign-in codes yet. Once they do, signing in with your password also asks for a 6-digit code sent to your email.${alertText}`] as const
    : emailReachable
      ? [MailCheck, "bg-success-soft text-success-ink", "On", <>Each time you sign in with your password, a 6-digit code is sent to <EmailText email={email} />.{alertText}</>] as const
      : [MailWarning, "bg-warning-soft text-warning-ink", "Needs an email you can open", <><EmailText email={email} /> can&apos;t receive email, so at your next sign-in you&apos;ll be asked for an address you can open. Change your email above to skip that step.</>] as const;
  return (
    <div className="flex items-start gap-3">
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone)}><Icon className="size-[18px]" /></span>
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{text}</p>
        {!enabled && isAdmin && (
          <p className="mt-2 text-[13px]"><Link href="/admin/settings/security#email" className="link">Turn on sign-in codes in Accounts &amp; security</Link></p>
        )}
        {enabled && <p className="mt-2 text-xs text-subtle">Signing in with Google doesn&apos;t ask for a code: Google already checked it&apos;s you.</p>}
      </div>
    </div>
  );
}

// --- Password -----------------------------------------------------------------------------------

function PasswordInput({ id, value, onChange, autoComplete }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} className="pr-10 pointer-coarse:pr-12" />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** 0–4: length, then the mix of lower case, upper case, digits and symbols. */
function strength(pw: string, min: number) {
  if (!pw) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  let score = pw.length >= min ? 1 : 0;
  if (pw.length >= min && kinds >= 2) score++;
  if (pw.length >= Math.max(min, 12) && kinds >= 3) score++;
  if (pw.length >= Math.max(min + 4, 14) && kinds >= 3) score++;
  return score;
}
const STRENGTH = [
  { label: "Too short", tone: "bg-danger", text: "text-danger-ink" },
  { label: "Weak", tone: "bg-serious", text: "text-serious-ink" },
  { label: "Fair", tone: "bg-warning", text: "text-warning-ink" },
  { label: "Good", tone: "bg-success", text: "text-success-ink" },
  { label: "Strong", tone: "bg-success", text: "text-success-ink" },
];

function PasswordForm({ min, onDone }: { min: number; onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const score = strength(next, min);
  const mismatch = confirm.length > 0 && confirm !== next;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setErrors({ confirm: "The two new passwords don't match." });
    setBusy(true);
    setErrors({});
    try {
      await send("/api/auth/password", "POST", { currentPassword: current, newPassword: next });
      toast.success("Password changed", { description: "You were signed out on your other devices." });
      setCurrent("");
      setNext("");
      setConfirm("");
      onDone();
    } catch (err) {
      const e2 = err as ClientError;
      setErrors(e2.fieldErrors ?? { _: e2.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Current password" error={errors.currentPassword}>{(id) => <PasswordInput id={id} autoComplete="current-password" value={current} onChange={setCurrent} />}</Field>
        <Field label="New password" error={errors.newPassword}>
          {(id) => (
            <div>
              <PasswordInput id={id} autoComplete="new-password" value={next} onChange={setNext} />
              <div className="mt-2 flex items-center gap-2" aria-live="polite">
                <div className="flex flex-1 gap-1">
                  {[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", next && score >= i ? STRENGTH[score].tone : "bg-surface-sunken")} />)}
                </div>
                <span className={cn("w-16 text-right text-[11px] font-medium", next ? STRENGTH[score].text : "text-subtle")}>{next ? STRENGTH[score].label : `${min}+ chars`}</span>
              </div>
            </div>
          )}
        </Field>
        <Field label="Repeat new password" error={errors.confirm ?? (mismatch ? "Doesn't match yet" : null)}>{(id) => <PasswordInput id={id} autoComplete="new-password" value={confirm} onChange={setConfirm} />}</Field>
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted">Use {min} or more characters; a few words with numbers or symbols are easiest to remember. Other devices are signed out when you change it.</p>
        <Button type="submit" loading={busy} disabled={!current || next.length < min || next !== confirm} className="shrink-0">Change password</Button>
      </div>
      {errors._ && <p className="text-sm text-danger-ink">{errors._}</p>}
    </form>
  );
}

// --- Google -------------------------------------------------------------------------------------

function GoogleConnect({ data, isAdmin, onChange }: { data: AccountOverview; isAdmin: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const disconnect = async () => {
    if (!confirm("Disconnect your Google account? You'll sign in with your email and password.")) return;
    setBusy(true);
    const r = await act(() => send("/api/auth/me/google", "DELETE"), { success: "Google account disconnected" });
    setBusy(false);
    if (r) onChange();
  };

  if (data.google.email) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/25 bg-success-soft/50 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-white shadow-xs"><GoogleMark className="size-5" /></span>
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium">Connected <ShieldCheck className="size-4 text-success-ink" /></p>
              <p className="truncate text-sm text-muted">{data.google.email}{data.google.linkedAt && <span className="text-subtle"> · since {formatDate(data.google.linkedAt)}</span>}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void disconnect()} loading={busy}><Unlink /> Disconnect</Button>
        </div>
        <p className="text-xs text-muted">
          {data.google.available
            ? "You can sign in with Google or with your email and password."
            : "Sign-in with Google is turned off at the moment, so use your email and password."}
        </p>
      </div>
    );
  }

  if (!data.google.available) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-dashed border-line-strong p-4">
        <GoogleMark className="mt-0.5 size-5 opacity-60" />
        <div className="text-sm">
          <p className="font-medium">Not set up yet</p>
          <p className="mt-0.5 text-muted">
            {isAdmin ? (
              <>Set it up once in <Link href="/admin/settings/security#google" className="link">Accounts &amp; security</Link>, then every staff member can connect their Google account here.</>
            ) : (
              "Ask an administrator to set up sign-in with Google. Then you can connect your Google account here."
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-xl text-sm text-muted">
        Connect the Google account you use for work. Afterwards, choose “Continue with Google” on the sign-in page. Your password keeps working too.
      </p>
      {/* A full page visit: the browser goes to Google and comes back here */}
      <a href="/api/auth/google/start?mode=link" className={buttonClass("secondary", "md", "shrink-0 gap-2.5")}>
        <GoogleMark /> Connect Google account
      </a>
    </div>
  );
}

// --- Sessions -----------------------------------------------------------------------------------

function SignOutOthers({ count, onDone }: { count: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!confirm(`Sign out of ${count} other device${count === 1 ? "" : "s"}? This browser stays signed in.`)) return;
    setBusy(true);
    const r = await act(() => send<{ count: number }>("/api/auth/me/sessions/sign-out-others", "POST"));
    setBusy(false);
    if (r) {
      toast.success(`Signed out of ${r.count} other device${r.count === 1 ? "" : "s"}`);
      onDone();
    }
  };
  return <Button variant="secondary" size="sm" onClick={() => void run()} loading={busy} className="shrink-0"><MonitorX /> Sign out of other devices</Button>;
}

function SessionList({ sessions, onChange }: { sessions: AccountSession[]; onChange: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const signOut = async (s: AccountSession) => {
    setBusy(s.id);
    const r = await act(() => send(`/api/auth/me/sessions/${s.id}`, "DELETE"), { success: `Signed out ${describeUserAgent(s.userAgent).label}` });
    setBusy(null);
    if (r) onChange();
  };
  return (
    <ul className="-my-3 divide-y divide-line">
      {sessions.map((s) => {
        const d = describeUserAgent(s.userAgent);
        const Icon = d.mobile ? Smartphone : Monitor;
        return (
          <li key={s.id} className="flex items-center gap-4 py-3.5">
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", s.current ? "bg-success-soft text-success-ink" : "bg-surface-muted text-muted")}><Icon className="size-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {d.label}
                {s.current && <Badge tone="success">This device</Badge>}
                {s.method === "google" && <Badge tone="neutral"><GoogleMark className="size-3" /> Google</Badge>}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {s.ip ?? "Unknown address"} · {s.current ? "Active now" : `Active ${formatRelative(s.lastSeenAt)}`} · Signed in {formatDate(s.createdAt)}
              </p>
            </div>
            {!s.current && <Button size="sm" variant="ghost" onClick={() => void signOut(s)} loading={busy === s.id}><LogOut /> Sign out</Button>}
          </li>
        );
      })}
    </ul>
  );
}

// --- Activity -----------------------------------------------------------------------------------

const ACTIVITY: Record<string, { icon: typeof LogIn; label?: string; tone: string }> = {
  "auth.login": { icon: LogIn, tone: "bg-primary-soft text-primary-ink" },
  "auth.logout": { icon: LogOut, label: "Signed out", tone: "bg-surface-muted text-muted" },
  "auth.password_changed": { icon: KeyRound, label: "Changed your password", tone: "bg-accent-soft text-accent-ink" },
  "auth.session_revoked": { icon: MonitorX, tone: "bg-surface-muted text-muted" },
  "auth.sessions_revoked": { icon: MonitorX, tone: "bg-surface-muted text-muted" },
  "auth.blocked": { icon: LockKeyhole, tone: "bg-danger-soft text-danger-ink" },
  "user.email_changed": { icon: Mail, tone: "bg-accent-soft text-accent-ink" },
  "user.profile_updated": { icon: UserRound, label: "Updated your name", tone: "bg-surface-muted text-muted" },
  "user.avatar_changed": { icon: Camera, label: "Changed your profile photo", tone: "bg-surface-muted text-muted" },
  "user.avatar_removed": { icon: Camera, label: "Removed your profile photo", tone: "bg-surface-muted text-muted" },
  "user.google_linked": { icon: ShieldCheck, tone: "bg-success-soft text-success-ink" },
  "user.google_unlinked": { icon: Unlink, tone: "bg-surface-muted text-muted" },
  "user.password_reset": { icon: KeyRound, tone: "bg-serious-soft text-serious-ink" },
  "user.updated": { icon: ShieldCheck, tone: "bg-surface-muted text-muted" },
  "user.created": { icon: UserRound, label: "Account created", tone: "bg-primary-soft text-primary-ink" },
};

function ActivityList({ items }: { items: AccountActivity[] }) {
  const rows = useMemo(() => items.map((a) => {
    const def = ACTIVITY[a.action] ?? { icon: History, tone: "bg-surface-muted text-muted" };
    const text = def.label ?? (a.summary ?? a.action).replace(/\btheir\b/g, "your");
    return { ...a, def, text, device: describeUserAgent(a.userAgent).label };
  }), [items]);
  if (!rows.length) return <p className="text-sm text-muted">Nothing yet.</p>;
  return (
    <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[17px] before:top-2 before:w-px before:bg-line">
      {rows.map((a) => (
        <li key={a.id} className="relative flex items-start gap-3.5">
          <span className={cn("relative z-10 grid size-9 shrink-0 place-items-center rounded-full ring-4 ring-surface", a.def.tone)}><a.def.icon className="size-4" /></span>
          <div className="min-w-0 flex-1 pt-1">
            <p className="text-sm">{a.text}</p>
            <p className="mt-0.5 text-xs text-muted">{formatRelative(a.createdAt)} · {a.device}{a.ip ? ` · ${a.ip}` : ""}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
