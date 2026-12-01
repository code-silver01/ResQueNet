"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template (c) its authors */

import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { AGENT_POS, EASE_OUT, Mark, PrimaryButton, Skyline, Stars } from "./primitives";
import { ROUTES } from "./constants";

const NAV_LINKS = [
  { id: "emergency", label: "One emergency" },
  { id: "slip", label: "The slip" },
  { id: "rules", label: "Ground rules" },
  { id: "roles", label: "Roles" },
];

export function SafetyStrip() {
  return (
    <div
      role="region"
      aria-label="Emergency safety notice"
      className="sticky top-0 z-[60] border-b-2 border-[#151b5b] bg-[var(--sun)] px-4 py-2 text-center font-mono text-[11px] font-semibold tracking-[0.04em] text-[#151b5b] sm:text-[12px]"
    >
      IN AN EMERGENCY CALL 112 FIRST. RESQNET DOES NOT DISPATCH RESCUE.
    </div>
  );
}

export function smoothScrollToId(id: string, reduced: boolean | null) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
}

export function Nav() {
  const [hovered, setHovered] = useState<string | null>(null);
  const reduced = useReducedMotion();

  return (
    <motion.header
      className="relative z-50 border-b border-[#151b5b]/15 bg-[var(--paper)]/90 backdrop-blur-xs"
      initial={{ opacity: 0, y: -14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: EASE_OUT, delay: 0.08 }}
    >
      <nav
        className="mx-auto flex h-20 max-w-[1320px] items-center justify-between px-5 sm:px-8"
        aria-label="Main navigation"
      >
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            smoothScrollToId("top", reduced);
          }}
          className="group flex items-center gap-2.5 text-[#151b5b] no-underline"
          aria-label="RESQNET top"
        >
          <Mark className="size-8 transition-transform duration-700 ease-[cubic-bezier(.16,1,.3,1)] group-hover:-rotate-[30deg]" />
          <span className="font-display text-[28px] leading-none font-extrabold tracking-[-0.01em] uppercase">
            RESQNET
          </span>
        </a>

        <ul className="hidden items-center md:flex" onPointerLeave={() => setHovered(null)}>
          {NAV_LINKS.map((link) => (
            <li key={link.id} className="relative">
              <a
                href={`#${link.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  smoothScrollToId(link.id, reduced);
                }}
                onPointerEnter={() => setHovered(link.id)}
                onFocus={() => setHovered(link.id)}
                onBlur={() => setHovered(null)}
                className="relative z-10 block px-4 py-2 text-[15px] font-medium text-[#151b5b] no-underline"
              >
                {link.label}
              </a>
              {hovered === link.id && (
                <motion.span
                  layoutId="rq-nav-ink"
                  aria-hidden="true"
                  className="rq-multiply absolute inset-x-2 bottom-1 h-[9px] rounded-[2px] bg-[var(--orange)]"
                  transition={{ type: "spring", stiffness: 420, damping: 36 }}
                />
              )}
            </li>
          ))}
        </ul>

        <a
          href={ROUTES.login}
          className="rq-btn inline-flex h-[42px] items-center rounded-full px-5 text-[14px] font-semibold text-[#151b5b] no-underline"
        >
          Open RESQNET
        </a>
      </nav>
    </motion.header>
  );
}

// Deterministic looping demo clock: 15s waiting countdown -> 3s ACCEPTED BY NGO1 -> 3s ESCALATED TO DISTRICT.
function useDemoLoop() {
  const [phaseSec, setPhaseSec] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPhaseSec((prev) => (prev + 1) % 21);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  if (phaseSec < 15) {
    const left = 15 - phaseSec;
    return {
      text: `RQ-1234, waiting for an NGO — ${String(left).padStart(2, "0")}s remaining`,
      state: "WAITING" as const,
    };
  }
  if (phaseSec < 18) {
    return {
      text: "RQ-1234 — ACCEPTED BY NGO1",
      state: "ACCEPTED" as const,
    };
  }
  return {
    text: "RQ-1234 — ESCALATED TO DISTRICT",
    state: "ESCALATED" as const,
  };
}

const HEADLINE = ["ONE REPORT.", "EVERY PORTAL."];

export function Hero() {
  const reduced = useReducedMotion();
  const posterRef = useRef<HTMLDivElement>(null);
  const [lightsOut, setLightsOut] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const demo = useDemoLoop();

  useEffect(() => {
    const id = window.setTimeout(() => setLightsOut(true), reduced ? 0 : 850);
    return () => window.clearTimeout(id);
  }, [reduced]);

  // Pointer nudges the halftone sun and city skyline in opposite directions like slipped duplicator plates.
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 120, damping: 20, mass: 0.5 });
  const sy = useSpring(py, { stiffness: 120, damping: 20, mass: 0.5 });
  const sunX = useTransform(sx, [-0.5, 0.5], [-16, 16]);
  const sunY = useTransform(sy, [-0.5, 0.5], [-12, 12]);
  const plateX = useTransform(sx, [-0.5, 0.5], [10, -10]);
  const plateY = useTransform(sy, [-0.5, 0.5], [7, -7]);
  const cityX = useTransform(sx, [-0.5, 0.5], [9, -9]);

  return (
    <section id="top" className="relative overflow-clip pt-12 pb-16 sm:pt-16 lg:pb-24">
      <div className="mx-auto grid max-w-[1320px] items-end gap-12 px-5 sm:px-8 lg:grid-cols-[1.06fr_1fr] lg:gap-14">
        <div className="relative z-10 lg:pb-4">
          <p className="mb-4 font-mono text-[12px] font-semibold tracking-[0.06em] text-[#2c4be0] uppercase">
            SUPERVISED BROWSER AGENT • RISOGRAPH FIELD EDITION
          </p>

          <h1 className="font-display text-[clamp(4.8rem,12.2vw,10.8rem)] leading-[0.86] font-black tracking-[-0.025em] text-[#151b5b] uppercase">
            {HEADLINE.map((line, index) => (
              <span key={line} className="block overflow-hidden pb-[0.05em]">
                <motion.span
                  className="block"
                  initial={{ y: "105%" }}
                  animate={{ y: "0%" }}
                  transition={{ duration: 1, ease: EASE_OUT, delay: 0.15 + index * 0.12 }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
          </h1>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.6 }}
          >
            <p className="mt-7 max-w-[35rem] text-[clamp(1.06rem,1.45vw,1.26rem)] leading-[1.52] text-[#151b5b]/80">
              RESQNET is a supervised browser agent for disaster response. Tell it what happened once. It searches the
              sources, fills the forms, waits for a human to approve, and tracks who actually answered.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
              <PrimaryButton href={ROUTES.login}>Open RESQNET</PrimaryButton>
              <a
                href="#emergency"
                onClick={(e) => {
                  e.preventDefault();
                  smoothScrollToId("emergency", reduced);
                }}
                className="rq-underline text-[17px] font-semibold text-[#151b5b] no-underline"
              >
                Watch one emergency
              </a>
            </div>

            <div className="mt-8 inline-flex flex-wrap items-center gap-2.5 rounded-xl border border-[#151b5b]/20 bg-[#fbfbf7] px-3.5 py-2 font-mono text-[12.5px] text-[#151b5b]">
              <span
                aria-hidden="true"
                className={`size-2.5 rounded-full ${demo.state === "WAITING"
                  ? "bg-[#ff5a1f] animate-pulse"
                  : demo.state === "ACCEPTED"
                    ? "bg-[#2c4be0]"
                    : "bg-[#ffc93c]"
                  }`}
              />
              <span className="font-semibold" aria-live="off">
                {demo.text}
              </span>
              <span className="text-[#151b5b]/55">• Demo loop, not live data</span>
            </div>
          </motion.div>
        </div>

        {/* Rounded poster frame */}
        <motion.div
          ref={posterRef}
          className="relative aspect-[4/5] w-full overflow-hidden rounded-[32px] bg-[var(--blue)] max-lg:aspect-[5/6]"
          initial={{ clipPath: "inset(100% 0% 0% 0% round 32px)" }}
          animate={{ clipPath: "inset(0% 0% 0% 0% round 32px)" }}
          transition={{ duration: 1.1, ease: [0.76, 0, 0.24, 1], delay: 0.12 }}
          onPointerMove={(e) => {
            if (reduced || e.pointerType !== "mouse" || !posterRef.current) return;
            const r = posterRef.current.getBoundingClientRect();
            px.set((e.clientX - r.left) / r.width - 0.5);
            py.set((e.clientY - r.top) / r.height - 0.5);
          }}
          onPointerLeave={() => {
            px.set(0);
            py.set(0);
          }}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: lightsOut ? 1 : 0 }}
            transition={{ duration: 1.5, delay: 0.5 }}
          >
            <Stars count={52} seed={3} />
          </motion.div>

          {/* Halftone orange sun with slipped cobalt shadow plate */}
          <motion.div
            aria-hidden="true"
            className="absolute top-[11%] right-[13%] size-[34%]"
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 1.5, ease: EASE_OUT, delay: 0.45 }}
          >
            <motion.div
              className="absolute top-[-12%] left-[24%] size-[88%] rounded-full bg-[#0f1442]/30"
              style={{ x: plateX, y: plateY }}
            />
            <motion.div
              className="absolute inset-0 rounded-full bg-[var(--orange)]"
              style={{ x: sunX, y: sunY }}
            />
            <motion.div
              className="rq-halftone rq-multiply absolute inset-0 rounded-full text-[#0f1442]/40"
              style={{ x: sunX, y: sunY }}
            />
          </motion.div>

          {/* Top poster edition stamp */}
          <div className="absolute top-6 left-6 z-10 font-mono text-[11px] font-semibold tracking-[0.06em] text-[#e8ecec]/85 uppercase">
            SECTOR 05 • NODE READY
          </div>

          {/* Seeded Skyline with one blinking orange SOS window */}
          <motion.div
            className="absolute bottom-0 left-1/2 aspect-[1200/360] w-[215%] -translate-x-1/2"
            style={{ x: cityX }}
          >
            <Skyline lit={lightsOut ? 0.14 : 1} stagger blinkSos className="absolute inset-0 h-full w-full" />

            <button
              type="button"
              className="absolute size-8 -translate-x-1/2 -translate-y-1/2 rounded-sm"
              style={{ left: `${AGENT_POS.left}%`, top: `${AGENT_POS.top}%` }}
              aria-label="Inspect SOS signal RQ-1234"
              aria-expanded={tipOpen}
              onPointerEnter={() => setTipOpen(true)}
              onPointerLeave={() => setTipOpen(false)}
              onFocus={() => setTipOpen(true)}
              onBlur={() => setTipOpen(false)}
              onClick={() => setTipOpen((open) => !open)}
            />

            <AnimatePresence>
              {(tipOpen || lightsOut) && (
                <motion.div
                  key={tipOpen ? "open" : "label"}
                  className="pointer-events-none absolute w-max -translate-x-1/2"
                  style={{ left: `${AGENT_POS.left}%`, bottom: `${100 - AGENT_POS.top + 5}%` }}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.35, ease: EASE_OUT, delay: tipOpen ? 0 : 2.0 }}
                >
                  <div className="rounded-[10px] border-2 border-[#151b5b] bg-[var(--paper)] px-3.5 py-2 text-[#151b5b] shadow-[0_12px_30px_-12px_rgba(15,20,66,0.65)]">
                    <p className="font-mono text-[12px] font-semibold uppercase">SOS • RQ-1234</p>
                    {tipOpen && (
                      <p className="mt-0.5 font-mono text-[11px] text-[#151b5b]/75">
                        Awaiting approval · NGO1 Pi LED: RED
                      </p>
                    )}
                  </div>
                  <span className="mx-auto block h-3 w-[2px] bg-[var(--paper)]" />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
