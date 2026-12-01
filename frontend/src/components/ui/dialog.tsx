"use client";

import { AnimatePresence, motion } from "motion/react";
import { Dialog as D } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Centered dialog with a soft scale-and-fade entrance. */
export function Dialog({
  open, onOpenChange, title, description, children, footer, className, size = "md",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const width = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <D.Portal forceMount>
            <D.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-50 bg-[#05081a]/45 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
            </D.Overlay>
            <D.Content asChild forceMount aria-describedby={description ? undefined : undefined}>
              <motion.div
                className={cn("fixed left-1/2 top-1/2 z-50 flex max-h-[88dvh] w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-lg outline-none", width, className)}
                initial={{ opacity: 0, scale: 0.96, x: "-50%", y: "-46%" }}
                animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
                exit={{ opacity: 0, scale: 0.97, x: "-50%", y: "-48%" }}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
              >
                <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
                  <div className="min-w-0">
                    <D.Title className="text-base font-semibold tracking-tight">{title}</D.Title>
                    {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{typeof title === "string" ? title : "Dialog"}</D.Description>}
                  </div>
                  <D.Close className="-mr-2 grid size-8 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10" aria-label="Close">
                    <X className="size-4" />
                  </D.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 scrollbar-thin">{children}</div>
                {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface-muted/60 px-6 py-3.5">{footer}</div>}
              </motion.div>
            </D.Content>
          </D.Portal>
        )}
      </AnimatePresence>
    </D.Root>
  );
}

/** Side sheet (navigation on phones, filters, detail panels). */
export function Sheet({
  open, onOpenChange, title, children, side = "right", className,
}: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: React.ReactNode; side?: "left" | "right" | "bottom"; className?: string }) {
  const from = side === "left" ? { x: "-100%" } : side === "right" ? { x: "100%" } : { y: "100%" };
  // The padding keeps the content clear of the notch and the home indicator (the viewport uses viewport-fit=cover).
  const pos =
    side === "left"
      ? "inset-y-0 left-0 w-[min(88vw,360px)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)]"
      : side === "right"
        ? "inset-y-0 right-0 w-[min(92vw,420px)] pb-[env(safe-area-inset-bottom)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
        : "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-3xl pb-[env(safe-area-inset-bottom)]";
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <D.Portal forceMount>
            <D.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-50 bg-[#05081a]/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            </D.Overlay>
            <D.Content asChild forceMount>
              <motion.div
                className={cn("fixed z-50 flex flex-col border-line bg-surface shadow-lg outline-none", pos, className)}
                initial={from}
                animate={{ x: 0, y: 0 }}
                exit={from}
                transition={{ type: "spring", stiffness: 320, damping: 34 }}
              >
                <div className="flex items-center justify-between gap-3 border-b border-line py-2.5 pl-5 pr-3">
                  <D.Title className="text-[15px] font-semibold">{title}</D.Title>
                  <D.Description className="sr-only">{title}</D.Description>
                  <D.Close className="grid size-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-surface-muted hover:text-foreground pointer-coarse:size-10" aria-label="Close">
                    <X className="size-4" />
                  </D.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">{children}</div>
              </motion.div>
            </D.Content>
          </D.Portal>
        )}
      </AnimatePresence>
    </D.Root>
  );
}
