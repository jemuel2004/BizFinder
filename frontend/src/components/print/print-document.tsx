"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Printer } from "lucide-react";
import { encode } from "uqr";
import { ROLE_LABELS } from "@bizfinder/shared/constants";
import { BrandMark } from "@/components/layout/brand";
import { useBranding, useMe } from "@/components/live/live-provider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * BizFinder's print template. Every printout is an A4 document with the site's letterhead
 * (logo, name, document type, reference number), a running header and "Page X of Y" on every
 * page, light colours even in dark mode, and no navigation or buttons. Pages with their own
 * printable document (reports, place fact sheets, area profiles) print only that document;
 * any other page prints its content under the generic letterhead. Styles: globals.css, "Print".
 */

const manila = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
const stamp = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The time the page is printed, refreshed just before the print preview is drawn. */
function usePrintTime() {
  const [at, setAt] = useState<Date | null>(null);
  useEffect(() => {
    const update = () => flushSync(() => setAt(new Date()));
    window.addEventListener("beforeprint", update);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- set once on the client (the server's clock would not match)
    setAt(new Date());
    return () => window.removeEventListener("beforeprint", update);
  }, []);
  return at;
}

/** "BF-20261126-1542": printed on every page, so a paper copy can be matched to its date. */
function reference(at: Date | null) {
  if (!at) return "";
  const p = Object.fromEntries(stamp.formatToParts(at).map((x) => [x.type, x.value]));
  return `BF-${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

const cssString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/</g, "\\3c ").replace(/[\r\n]+/g, " ")}"`;

/** Running header and footer on every printed page (Chrome and Edge draw @page margin boxes). */
function PageSetup({ left, right, footer }: { left: string; right: string; footer: string }) {
  const box = "font: 500 7.5pt/1.2 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; color: #6b7080;";
  const css = `@page {
  @top-left { content: ${cssString(left)}; ${box} vertical-align: bottom; padding-bottom: 3mm; }
  @top-right { content: ${cssString(right)}; ${box} vertical-align: bottom; padding-bottom: 3mm; }
  @bottom-left { content: ${cssString(footer)}; ${box} vertical-align: top; padding-top: 3mm; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); ${box} vertical-align: top; padding-top: 3mm; }
}`;
  return <style media="print" dangerouslySetInnerHTML={{ __html: css }} />;
}

function Letterhead({ kind, at }: { kind: string; at: Date | null }) {
  const { siteName } = useBranding();
  return (
    <div className="print-head">
      <div className="print-brand">
        <BrandMark className="size-11 rounded-[11px]" />
        <div>
          <p className="print-brand-name">{siteName}</p>
          <p className="print-brand-sub">Philippine places directory and map</p>
        </div>
      </div>
      <div className="print-kind-block">
        <p className="print-kind">{kind}</p>
        {at && <p className="print-ref">Ref. {reference(at)}</p>}
      </div>
    </div>
  );
}

export type PrintDetail = { label: string; value: React.ReactNode };

/** Columns for the details box so that its rows come out full (6 → 3 × 2, 8 → 4 × 2, 5 → 5). */
const metaColumns = (n: number) => (n <= 5 ? n : n % 4 === 0 ? 4 : n % 3 === 0 ? 3 : 4);

/**
 * A printable document: hidden on screen, the only thing printed from its page.
 * `signatures` adds "Prepared by / Reviewed by / Approved by" lines for reports filed on paper.
 */
export function PrintDocument({ kind, title, subtitle, details, signatures, qr, footnote, children }: {
  kind: string;
  title: string;
  subtitle?: React.ReactNode;
  details?: PrintDetail[];
  signatures?: boolean;
  /** A link printed as a QR code beside the title ("scan for directions and updates") */
  qr?: { url: string; label: string };
  footnote?: React.ReactNode;
  children: React.ReactNode;
}) {
  const at = usePrintTime();
  const me = useMe();
  const { siteName } = useBranding();
  const shown = [...(details ?? []), ...(me ? [{ label: "Prepared by", value: me.fullName }] : []), { label: "Printed", value: at ? manila.format(at) : "" }];
  const root = useRef<HTMLElement>(null);
  // Pictures in the printout (a satellite view, photos) finish loading before the print dialog opens.
  useEffect(() => {
    const onPrepare = (e: Event) => {
      const pending = [...(root.current?.querySelectorAll("img") ?? [])].filter((img) => !img.complete);
      if (!pending.length) return;
      (e as PrintPrepareEvent).detail.wait.push(Promise.all(pending.map((img) => new Promise((done) => {
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }))));
    };
    window.addEventListener(PRINT_PREPARE, onPrepare);
    return () => window.removeEventListener(PRINT_PREPARE, onPrepare);
  }, []);
  return (
    <section ref={root} className="print-only print-doc" aria-hidden>
      <PageSetup left={`${siteName} · ${kind}`} right={title} footer={at ? `Ref. ${reference(at)} · Printed ${manila.format(at)}` : siteName} />
      <Letterhead kind={kind} at={at} />
      <div className="print-rule" />
      <div className="print-title-row">
        <div className="min-w-0">
          <h1 className="print-title">{title}</h1>
          {subtitle && <p className="print-subtitle">{subtitle}</p>}
        </div>
        {qr && (
          <div className="print-qr">
            <QrCode value={qr.url} />
            <p>{qr.label}</p>
          </div>
        )}
      </div>
      <dl className="print-meta" style={{ gridTemplateColumns: `repeat(${metaColumns(shown.length)}, minmax(0, 1fr))` }}>
        {shown.map((d) => (
          <div key={d.label}>
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          </div>
        ))}
      </dl>
      {children}
      {signatures && (
        <div className="print-signatures">
          {[
            { role: "Prepared by", name: me?.fullName, title: me ? ROLE_LABELS[me.role] : undefined },
            { role: "Reviewed by" },
            { role: "Approved by" },
          ].map((s) => (
            <div key={s.role}>
              <p className="print-sign-role">{s.role}</p>
              <div className="print-sign-line">
                <p className="print-sign-name">{s.name ?? "\u00a0"}</p>
                <p className="print-sign-title">{s.title ?? "Name, position and date"}</p>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="print-foot">
        {footnote}
        <p>
          Place data © OpenStreetMap contributors (ODbL 1.0) and the sources named in each record; boundaries: PSA PSGC.
          Counts reflect places mapped in {siteName}, not every establishment.
        </p>
      </div>
    </section>
  );
}

/** The letterhead on any other printed page: logo, name, the page's title, when and by whom it was printed. */
export function PrintLetterhead() {
  const at = usePrintTime();
  const me = useMe();
  const pathname = usePathname();
  const { siteName } = useBranding();
  const [title, setTitle] = useState("");
  useEffect(() => {
    const value = () => document.title.replace(/\s·\s.*$/, "");
    const read = () => flushSync(() => setTitle(value()));
    window.addEventListener("beforeprint", read);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the title is only known in the browser
    setTitle(value());
    return () => window.removeEventListener("beforeprint", read);
  }, [pathname]);
  const kind = pathname.startsWith("/admin") ? "Console printout" : "Public directory";
  return (
    <section className="print-only print-generic" aria-hidden>
      <PageSetup left={`${siteName} · ${title}`} right={kind} footer={at ? `Ref. ${reference(at)} · Printed ${manila.format(at)}` : siteName} />
      <Letterhead kind={kind} at={at} />
      <div className="print-rule" />
      <p className="print-generic-line">
        <strong>{title}</strong>
        {at && <> · Printed {manila.format(at)}</>}
        {me && <> · by {me.fullName}</>}
      </p>
    </section>
  );
}

/** A QR code drawn as crisp SVG squares (prints sharply at any size). */
export function QrCode({ value, className }: { value: string; className?: string }) {
  const path = useMemo(() => {
    const { data, size } = encode(value, { ecc: "M", border: 0 });
    let d = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (data[y][x]) d += `M${x} ${y}h1v1h-1z`;
    }
    return { d, size };
  }, [value]);
  return (
    <svg viewBox={`-1 -1 ${path.size + 2} ${path.size + 2}`} className={cn("print-qr-code", className)} shapeRendering="crispEdges" role="img" aria-label="QR code">
      <rect x={-1} y={-1} width={path.size + 2} height={path.size + 2} fill="#fff" />
      <path d={path.d} fill="#111318" />
    </svg>
  );
}

/**
 * Parts of a printout that need loading first (a satellite picture) listen for this event and
 * add a promise; printing waits for them (at most a few seconds), then opens the print dialog.
 */
export type PrintPrepareEvent = CustomEvent<{ wait: Promise<unknown>[] }>;
export const PRINT_PREPARE = "bizfinder:print-prepare";

export async function printPage() {
  const wait: Promise<unknown>[] = [];
  window.dispatchEvent(new CustomEvent(PRINT_PREPARE, { detail: { wait } }));
  if (wait.length) await Promise.race([Promise.allSettled(wait), new Promise((r) => setTimeout(r, 4000))]);
  window.print();
}

/** Opens the print dialog; the page prints with the template above. */
export function PrintButton({ label = "Print", variant = "secondary", size = "md", className }: { label?: string; variant?: "secondary" | "ghost"; size?: "sm" | "md"; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await printPage();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Printer /> {label}
    </Button>
  );
}
