"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Lightbulb, Moon, Sun, Sunrise, Sunset } from "lucide-react";
import type { SessionUser } from "@bizfinder/shared/types";
import { useMe } from "@/components/live/live-provider";
import { cn } from "@/lib/utils";

/*
 * The dashboard's welcome: a greeting for the time of day, a live Philippine clock, the sun's
 * (or moon's) path across today's sky, and facts about the directory that change every few
 * seconds. The sky follows Manila time: dawn, day, golden hour, night (with stars).
 * Click the sun or the moon.
 */

const MANILA_MIN = 8 * 60; // UTC+8, no daylight saving

function manila(ms: number) {
  const d = new Date(ms + MANILA_MIN * 60_000);
  return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), y: d.getUTCFullYear(), mo: d.getUTCMonth(), day: d.getUTCDate() };
}

/** Sunrise and sunset in Manila, minutes after local midnight (NOAA approximation, within a minute or two). */
function sunTimes(ms: number) {
  const p = manila(ms);
  const doy = Math.round((Date.UTC(p.y, p.mo, p.day) - Date.UTC(p.y, 0, 1)) / 86_400_000) + 1;
  const g = ((2 * Math.PI) / 365) * (doy - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const lat = (14.5995 * Math.PI) / 180;
  const ha = (Math.acos(Math.cos((90.833 * Math.PI) / 180) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl)) * 180) / Math.PI;
  const lon = 120.9842;
  return { rise: 720 - 4 * (lon + ha) - eq + MANILA_MIN, set: 720 - 4 * (lon - ha) - eq + MANILA_MIN };
}

type Phase = "night" | "dawn" | "day" | "dusk";

const SKY: Record<Phase, string> = {
  night: "linear-gradient(115deg, #070d26 0%, #121a4a 45%, #262566 100%)",
  dawn: "linear-gradient(115deg, #1d2160 0%, #5b3f8f 42%, #d9708a 78%, #f4ab6c 100%)",
  day: "linear-gradient(115deg, #1637b0 0%, #2a63df 48%, #49a3ef 100%)",
  dusk: "linear-gradient(115deg, #1b1f57 0%, #6e3678 42%, #e0644f 80%, #f5a44a 100%)",
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const clockTime = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${pad(m % 60)} ${h < 12 ? "AM" : "PM"}`;
};
const span = (min: number) => {
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

/** The clock ticks once a second, in step with the wall clock. */
function subscribeSeconds(fn: () => void) {
  let t: ReturnType<typeof setTimeout>;
  const tick = () => {
    fn();
    t = setTimeout(tick, 1000 - (Date.now() % 1000) + 8);
  };
  t = setTimeout(tick, 1000 - (Date.now() % 1000) + 8);
  return () => clearTimeout(t);
}
const currentSecond = () => Math.floor(Date.now() / 1000) * 1000;

/**
 * A fixed pseudo-random number in [0, 1) for star `i`, property `n`. Integer maths only: a
 * Math.sin-based hash can differ in the last bit between Node and the browser, which made the
 * server-rendered stars fail hydration.
 */
function hash01(i: number, n: number) {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fixed = (v: number) => Math.round(v * 1000) / 1000;

/** Stars at fixed, pseudo-random spots (the same on the server and in the browser). */
const STARS = Array.from({ length: 46 }, (_, i) => {
  const r = (n: number) => hash01(i, n);
  return { x: fixed(r(1) * 100), y: fixed(r(2) * 92), size: fixed(1 + r(3) * 1.8), delay: fixed(r(4) * 5), duration: fixed(2.4 + r(5) * 3.2) };
});

const CLOUDS = [
  { top: "8%", scale: 1, duration: 95, delay: -20, opacity: 0.13 },
  { top: "58%", scale: 0.7, duration: 130, delay: -75, opacity: 0.1 },
  { top: "34%", scale: 0.85, duration: 160, delay: -120, opacity: 0.08 },
];

function Cloud({ scale }: { scale: number }) {
  return (
    <svg viewBox="0 0 120 48" width={150 * scale} height={60 * scale} aria-hidden>
      <path d="M22 44h78a18 18 0 0 0 2-35.9A26 26 0 0 0 54 6a20 20 0 0 0-33 10A14 14 0 0 0 22 44Z" fill="white" />
    </svg>
  );
}

export function WelcomeBanner({ user, facts, serverNow }: { user: SessionUser; facts: string[]; serverNow: number }) {
  const me = useMe(user) ?? user;
  const now = useSyncExternalStore(subscribeSeconds, currentSecond, () => serverNow);
  const t = manila(now);
  const minutes = t.h * 60 + t.m + t.s / 60;
  const sun = sunTimes(now);
  const phase: Phase =
    minutes < sun.rise - 40 || minutes > sun.set + 40 ? "night" : minutes < sun.rise + 35 ? "dawn" : minutes > sun.set - 55 ? "dusk" : "day";
  const isDay = minutes >= sun.rise && minutes <= sun.set;
  const greeting = t.h < 5 ? "Still up" : t.h < 12 ? "Good morning" : t.h < 18 ? "Good afternoon" : "Good evening";
  const name = me.fullName.length <= 26 ? me.fullName : me.fullName.split(/\s+/)[0];
  // Spelled out here (not Intl) so the server and the browser write it the same way
  const date = `${WEEKDAYS[new Date(Date.UTC(t.y, t.mo, t.day)).getUTCDay()]}, ${t.day} ${MONTHS[t.mo]} ${t.y}`;

  // Where the sun (or the moon) is on its arc, 0 → 1
  const progress = isDay
    ? (minutes - sun.rise) / (sun.set - sun.rise)
    : ((minutes < sun.rise ? minutes + 1440 : minutes) - sun.set) / (sun.rise + 1440 - sun.set);
  const angle = Math.PI * (1 - Math.min(1, Math.max(0, progress)));
  const ARC = { cx: 110, cy: 92, r: 84 };
  const body = { x: ARC.cx + ARC.r * Math.cos(angle), y: ARC.cy - ARC.r * Math.sin(angle) };
  const until = isDay ? `Sunset in ${span(sun.set - minutes)}` : `Sunrise in ${span((minutes < sun.rise ? sun.rise : sun.rise + 1440) - minutes)}`;

  // Facts rotate every 7 seconds (paused while the pointer is over them); click for the next one.
  const [fact, setFact] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || facts.length < 2) return;
    const id = setInterval(() => setFact((f) => (f + 1) % facts.length), 7000);
    return () => clearInterval(id);
  }, [paused, facts.length]);

  // A small celebration when the sun or the moon is clicked
  const [party, setParty] = useState(0);

  const h12 = t.h % 12 || 12;
  const digits = `${pad(h12)}${pad(t.m)}`;

  return (
    <section data-print="hide" className="relative isolate overflow-hidden rounded-[26px] text-white shadow-lg" style={{ background: SKY[phase] }} aria-label="Welcome">
      {/* Sky */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        {(phase === "night" || phase === "dawn" || phase === "dusk") && (
          <div className={cn("absolute inset-0 transition-opacity duration-1000", phase === "night" ? "opacity-100" : "opacity-40")}>
            {STARS.map((s, i) => (
              <span
                key={i}
                className="absolute rounded-full bg-white"
                style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size, animation: `twinkle ${s.duration}s ease-in-out ${s.delay}s infinite` }}
              />
            ))}
            {phase === "night" && (
              <span className="absolute right-[38%] top-[12%] h-px w-28 origin-left bg-gradient-to-r from-white to-transparent" style={{ animation: "shooting-star 9s linear 3s infinite" }} />
            )}
          </div>
        )}
        {phase !== "night" &&
          CLOUDS.map((c, i) => (
            <div key={i} className="absolute inset-x-0" style={{ top: c.top, opacity: c.opacity, animation: `cloud-drift ${c.duration}s linear ${c.delay}s infinite` }}>
              <Cloud scale={c.scale} />
            </div>
          ))}
        <div className="absolute -bottom-24 -left-20 size-72 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -right-16 -top-28 size-80 rounded-full blur-3xl" style={{ background: isDay ? "rgb(255 214 102 / 0.28)" : "rgb(160 170 255 / 0.18)" }} />
      </div>

      <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.16em] text-white/75">
            {phase === "dawn" ? <Sunrise className="size-4" /> : phase === "dusk" ? <Sunset className="size-4" /> : isDay ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {date}
          </p>
          <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">
            {greeting}, {name}
            {t.h < 5 ? "?" : ""} <span className="wave-hand" aria-hidden>👋</span>
          </h1>
          <p className="mt-1.5 text-[15px] text-white/80">Here&apos;s how your directory is doing today.</p>

          {facts.length > 0 && (
            <button
              type="button"
              onClick={() => setFact((f) => (f + 1) % facts.length)}
              onMouseEnter={() => setPaused(true)}
              onMouseLeave={() => setPaused(false)}
              className="group mt-5 flex w-full max-w-2xl items-start gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 text-left backdrop-blur-md transition-colors hover:bg-white/[0.14]"
              aria-label="Next fact"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#f0a50f]/25 text-[#ffd27a]"><Lightbulb className="size-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">Did you know?</span>
                <span className="relative mt-0.5 block min-h-[1.5em] overflow-hidden text-[14px] leading-relaxed">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={fact}
                      className="block"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {facts[fact % facts.length]}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <span className="mt-2 flex gap-1" aria-hidden>
                  {facts.map((_, i) => (
                    <span key={i} className={cn("h-1 rounded-full transition-all duration-500", i === fact % facts.length ? "w-5 bg-white" : "w-1.5 bg-white/35")} />
                  ))}
                </span>
              </span>
            </button>
          )}
        </div>

        {/* Sun path and clock */}
        <div className="rounded-3xl border border-white/15 bg-white/[0.08] p-5 backdrop-blur-md lg:w-[300px]">
          <div className="relative mx-auto h-[104px] w-[220px]">
            <svg viewBox="0 0 220 104" className="absolute inset-0 size-full overflow-visible" aria-hidden>
              <path d={`M${ARC.cx - ARC.r} ${ARC.cy} A ${ARC.r} ${ARC.r} 0 0 1 ${ARC.cx + ARC.r} ${ARC.cy}`} fill="none" stroke="white" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 5" />
              <line x1="8" x2="212" y1={ARC.cy} y2={ARC.cy} stroke="white" strokeOpacity="0.25" />
            </svg>
            <button
              type="button"
              onClick={() => setParty((n) => n + 1)}
              className="absolute grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full outline-offset-4 transition-[left,top] duration-1000"
              style={{ left: body.x, top: body.y }}
              aria-label={isDay ? "The sun: click for a surprise" : "The moon: click for a surprise"}
              title={until}
            >
              <span key={party} className="relative grid place-items-center" style={party ? { animation: "celebrate 0.9s cubic-bezier(0.22,1,0.36,1)" } : undefined}>
                {isDay ? (
                  <>
                    <span className="absolute size-12 rounded-full bg-[#ffd35a]/40 blur-md" style={{ animation: "sun-glow 3.2s ease-in-out infinite" }} />
                    <svg viewBox="0 0 40 40" className="relative size-9" style={{ animation: "spin-rays 24s linear infinite" }}>
                      {Array.from({ length: 8 }, (_, i) => (
                        <line key={i} x1="20" y1="3" x2="20" y2="8" stroke="#ffe08a" strokeWidth="2.4" strokeLinecap="round" transform={`rotate(${i * 45} 20 20)`} />
                      ))}
                      <circle cx="20" cy="20" r="8.5" fill="#ffd23f" />
                    </svg>
                  </>
                ) : (
                  <>
                    <span className="absolute size-11 rounded-full bg-[#c9d4ff]/30 blur-md" style={{ animation: "sun-glow 4s ease-in-out infinite" }} />
                    <svg viewBox="0 0 40 40" className="relative size-8">
                      <path d="M27 6a14 14 0 1 0 7 25A16 16 0 0 1 27 6Z" fill="#f3f1ff" />
                    </svg>
                  </>
                )}
              </span>
              {party > 0 && (
                <span key={`s${party}`} aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
                  {Array.from({ length: 10 }, (_, i) => (
                    <span
                      key={i}
                      className="absolute left-0 top-0 size-1.5 rounded-full"
                      style={{ background: ["#ffd23f", "#ffffff", "#ee7fac", "#7fb2ff"][i % 4], ["--a" as string]: `${i * 36}deg`, animation: "sparkle-out 0.8s ease-out forwards" }}
                    />
                  ))}
                </span>
              )}
            </button>
            <span className="absolute -bottom-1 left-0 text-[10.5px] text-white/65">{isDay ? clockTime(sun.rise) : clockTime(sun.set)}</span>
            <span className="absolute -bottom-1 right-0 text-[10.5px] text-white/65">{isDay ? clockTime(sun.set) : clockTime(sun.rise)}</span>
          </div>
          <p className="mt-3 text-center text-[11.5px] font-medium text-white/70">{until}</p>

          <div className="mt-3 flex items-end justify-center gap-1.5" role="timer" aria-label={`Philippine time ${h12}:${pad(t.m)} ${t.h < 12 ? "AM" : "PM"}`}>
            <span className="num flex text-[42px] font-semibold leading-none tracking-tight">
              {digits.split("").map((d, i) => (
                <span key={i} className="contents">
                  {i === 2 && <span className="mx-0.5 animate-pulse text-white/60">:</span>}
                  <Digit value={d} />
                </span>
              ))}
            </span>
            <span className="mb-1 flex flex-col items-start leading-none">
              <span className="num rounded-md bg-white/15 px-1.5 py-0.5 text-[12px] font-semibold"><Digit value={pad(t.s)[0]} /><Digit value={pad(t.s)[1]} /></span>
              <span className="mt-1 text-[11px] font-semibold text-white/75">{t.h < 12 ? "AM" : "PM"}</span>
            </span>
          </div>
          <p className="mt-2 text-center text-[11px] text-white/60">Philippine Standard Time · UTC+8</p>
        </div>
      </div>
    </section>
  );
}

/** One clock digit that rolls up when it changes. */
function Digit({ value }: { value: string }) {
  return (
    <span className="relative inline-block w-[0.62em] overflow-hidden text-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          className="inline-block"
          initial={{ y: "70%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-70%", opacity: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
