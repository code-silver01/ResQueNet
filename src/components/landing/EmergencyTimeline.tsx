"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template (c) its authors */

import { useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { EASE_OUT, Skyline, Stars } from "./primitives";

const TOTAL_SECONDS = 60;

const STEPS = [
  {
    at: 0,
    time: "00:00",
    title: "Citizen reports once.",
    body: "Voice or free text intake parses headcount, hazards, injuries, and wheelchair needs. You confirm every field before any search begins.",
    tally: "Priority score: 10/15 (rule-based)",
  },
  {
    at: 10,
    time: "00:10",
    title: "Sources checked live.",
    body: "Playwright visits official advisories, rescue rosters, shelters, and hospitals. Non-wheelchair shelters are filtered out deterministically.",
    tally: "4 portals inspected",
  },
  {
    at: 22,
    time: "00:22",
    title: "Forms filled, then paused.",
    body: "The browser populates every required portal input, captures a full-resolution screenshot, and stops cold for human review.",
    tally: "Status: Awaiting approval",
  },
  {
    at: 35,
    time: "00:35",
    title: "Broadcast to NGOs + Pi box.",
    body: "Upon citizen confirmation, RQ-1234 broadcasts atomically to NGO1, NGO2, and NGO3 while NGO1's Raspberry Pi sounds RED + buzzer.",
    tally: "60s NGO window starts",
  },
  {
    at: 48,
    time: "00:48",
    title: "First accept or escalate.",
    body: "First valid acceptance wins atomically (or times out to District Authority and prepares a CRC-16 hex emergency packet).",
    tally: "Atomic lock verified",
  },
  {
    at: 56,
    time: "01:00",
    title: "Official receipt logged.",
    body: "Only after explicit human approval does the agent click submit, read back the real confirmation reference, and log the slip.",
    tally: "Reference confirmed",
  },
];

const MARKERS = ["00s", "10s", "20s", "30s", "40s", "50s", "60s"];

function formatSec(progress: number) {
  const sec = Math.min(TOTAL_SECONDS, Math.max(0, Math.round(progress * TOTAL_SECONDS)));
  const mm = String(Math.floor(sec / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function EmergencyTimeline() {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const [step, setStep] = useState(0);
  const [cityLit, setCityLit] = useState(0);

  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ["start start", "end end"],
  });
  const p = useTransform(scrollYProgress, [0, 0.92], [0, 1], { clamp: true });

  // Ink plates cross-fade smoothly: blue sky -> deep night -> urgent crimson -> morning sun -> paper.
  const sky = useTransform(
    p,
    [0, 0.16, 0.66, 0.82, 0.92, 1],
    ["#2c4be0", "#0f1442", "#0f1442", "#b2374a", "#ffc93c", "#e8ecec"]
  );
  const textInk = useTransform(p, [0.84, 0.92], ["#e8ecec", "#151b5b"]);
  const starOpacity = useTransform(p, [0, 0.18, 0.68, 0.82], [0.25, 1, 1, 0]);
  const moonX = useTransform(p, [0, 0.85], ["7%", "58%"]);
  const moonY = useTransform(p, [0, 0.42, 0.85], ["74%", "24%", "78%"]);
  const sunY = useTransform(p, [0.78, 1], ["120%", "42%"]);
  const railScale = useTransform(p, [0, 1], [0, 1]);

  useMotionValueEvent(p, "change", (value) => {
    if (clockRef.current) clockRef.current.textContent = formatSec(value);
    const curSec = value * TOTAL_SECONDS;
    let index = 0;
    STEPS.forEach((s, i) => {
      if (curSec >= s.at - 1) index = i;
    });
    setStep((prev) => (prev === index ? prev : index));
    const lit = value < 0.88 ? 0 : Math.round(((value - 0.88) / 0.12) * 10) / 10;
    setCityLit((prev) => (prev === lit ? prev : lit));
  });

  const current = STEPS[step];

  return (
    <section
      ref={trackRef}
      id="emergency"
      className="relative h-[500vh]"
      aria-label="One emergency walkthrough from 00:00 to 01:00"
    >
      <motion.div
        className="sticky top-0 h-svh overflow-hidden"
        style={{ backgroundColor: sky, color: textInk }}
      >
        <motion.div style={{ opacity: starOpacity }}>
          <Stars count={85} seed={21} />
        </motion.div>

        {/* Arcing halftone orange moon */}
        <motion.div
          aria-hidden="true"
          className="absolute size-[clamp(90px,13vw,180px)] -translate-x-1/2 -translate-y-1/2"
          style={{ left: moonX, top: moonY }}
        >
          <div className="absolute inset-0 rounded-full bg-[var(--orange)]" />
          <div className="rq-halftone rq-multiply absolute inset-0 rounded-full text-[#0f1442]/35" />
        </motion.div>

        {/* Rising morning sun */}
        <motion.div
          aria-hidden="true"
          className="absolute right-[6%] size-[clamp(160px,21vw,310px)] rounded-full bg-[var(--sun)]"
          style={{ top: sunY }}
        />

        <div className="relative mx-auto flex h-full max-w-[1320px] flex-col px-5 pt-14 sm:px-8 sm:pt-16">
          <div className="flex items-baseline justify-between gap-6">
            <h2 className="max-w-[20ch] text-[clamp(1.05rem,1.4vw,1.25rem)] leading-snug font-semibold">
              One emergency, start to verified slip.
            </h2>
            <p className="hidden font-mono text-[12px] opacity-80 sm:block">
              Keep scrolling — watch the 60s clock unfold.
            </p>
          </div>

          {/* Scrub progress rail */}
          <div className="relative mt-5" aria-hidden="true">
            <div className="flex justify-between font-mono text-[11px] opacity-75 sm:text-[12px]">
              {MARKERS.map((m) => (
                <span key={m} className="w-0 text-center">
                  <span className="-ml-[1.5ch] inline-block">{m}</span>
                </span>
              ))}
            </div>
            <div className="relative mt-2 h-[3px]">
              <div className="absolute inset-0 bg-current opacity-25" />
              <motion.div
                className="absolute inset-0 origin-left bg-[var(--orange)]"
                style={{ scaleX: railScale }}
              />
            </div>
          </div>

          {/* Giant scroll clock + step copy */}
          <div className="relative grid flex-1 content-start gap-6 pt-[4vh] lg:grid-cols-[1.2fr_1fr] lg:items-start lg:gap-12 lg:pt-[7vh]">
            <span
              ref={clockRef}
              aria-hidden="true"
              className="font-display block text-[clamp(7rem,22vw,19rem)] leading-[0.8] font-black tracking-[-0.03em] tabular-nums"
            >
              00:00
            </span>

            <div className="relative min-h-[13rem] lg:pt-[1vh]" aria-hidden="true">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={current.time}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 26 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -18 }}
                  transition={{ duration: 0.45, ease: EASE_OUT }}
                >
                  <p className="font-mono text-[13px] opacity-75">STAGE T+{current.time}</p>
                  <h3 className="font-display mt-2 text-[clamp(2.5rem,4.5vw,4.2rem)] leading-[0.9] font-extrabold uppercase">
                    {current.title}
                  </h3>
                  <p className="mt-4 max-w-[30rem] text-[clamp(1rem,1.25vw,1.16rem)] leading-[1.52] opacity-85">
                    {current.body}
                  </p>
                  <p className="mt-5 inline-flex items-center gap-2.5 font-mono text-[13px] font-semibold">
                    <span className="size-2.5 rounded-[2px] bg-[var(--orange)]" aria-hidden="true" />
                    {current.tally}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Sticky bottom skyline */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[28vh] min-h-[160px]">
          <Skyline
            lit={cityLit}
            body="#080b2e"
            off="#1a2060"
            className="absolute inset-0 h-full w-full"
          />
        </div>
      </motion.div>

      <ol className="sr-only">
        {STEPS.map((s) => (
          <li key={s.time}>
            {s.time} {s.title} {s.body} {s.tally}
          </li>
        ))}
      </ol>
    </section>
  );
}
