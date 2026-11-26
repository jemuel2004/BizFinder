"use client";

import { animate, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { formatNumber } from "@bizfinder/shared/format";

/** Fades and lifts its children into place the first time they scroll into view. */
export function Reveal({ children, delay = 0, className, as = "div" }: { children: React.ReactNode; delay?: number; className?: string; as?: "div" | "section" | "li" }) {
  const Tag = motion[as];
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </Tag>
  );
}

/** A staggered group: each direct child rises in shortly after the previous one. */
export function Stagger({ children, className, step = 0.05 }: { children: React.ReactNode[]; className?: string; step?: number }) {
  return (
    <div className={className}>
      {children.map((child, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, y: 14 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-40px" }}
          transition={{ duration: 0.5, delay: Math.min(i, 12) * step, ease: [0.22, 1, 0.36, 1] }}
        >
          {child}
        </motion.div>
      ))}
    </div>
  );
}

/** Counts up to a number when it first becomes visible. */
/**
 * A number that counts up when it scrolls into view. The real value is always in the page (server
 * render, search engines, copied text, numbers already on screen when the page opens); only numbers
 * that start below the fold count up from 0, once, when the visitor scrolls to them.
 */
export function CountUp({ value, duration = 1.4, className }: { value: number; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduce) return;
    const box = el.getBoundingClientRect();
    if (box.top < window.innerHeight && box.bottom > 0) return; // already visible: keep the real number
    setShown(0);
    let controls: { stop: () => void } | undefined;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      io.disconnect();
      controls = animate(0, value, { duration, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setShown(Math.round(v)), onComplete: () => setShown(null) });
    });
    io.observe(el);
    return () => {
      io.disconnect();
      controls?.stop();
    };
  }, [value, duration, reduce]);
  return (
    <span ref={ref} className={className}>
      {formatNumber(shown ?? value)}
    </span>
  );
}
