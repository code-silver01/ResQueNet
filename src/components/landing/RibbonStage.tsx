"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template and Astro Association bubble poster template (c) their authors */

import { useRef, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import { Mark } from "./primitives";

function RibbonMarquee({
  text,
  reverse = false,
  duration = 28,
}: {
  text: string;
  reverse?: boolean;
  duration?: number;
}) {
  const reps = Array.from({ length: 8 });
  const run = (key: string) => (
    <div key={key} className="flex" aria-hidden={key === "b" ? true : undefined}>
      {reps.map((_, i) => (
        <span
          key={i}
          className="font-display inline-flex items-center gap-4 pr-8 text-[clamp(1.25rem,2.7vw,2.4rem)] font-black tracking-[-0.01em] whitespace-nowrap uppercase"
        >
          <span>{text}</span>
          <Mark className="size-7 shrink-0" />
        </span>
      ))}
    </div>
  );

  return (
    <div
      className={`rq-marq ${reverse ? "rq-marq-r" : ""}`}
      style={{ ["--d" as string]: `${duration}s` } as CSSProperties}
    >
      {run("a")}
      {run("b")}
    </div>
  );
}

export function RibbonStage() {
  const reduced = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType !== "mouse" || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width - 0.5) * 2;
    const my = ((e.clientY - r.top) / r.height - 0.5) * 2;
    stageRef.current.style.setProperty("--mx", mx.toFixed(3));
    stageRef.current.style.setProperty("--my", my.toFixed(3));
  };

  const onLeave = () => {
    if (!stageRef.current) return;
    stageRef.current.style.setProperty("--mx", "0");
    stageRef.current.style.setProperty("--my", "0");
  };

  return (
    <section className="relative py-8 sm:py-14" aria-label="Supervised coordination principles">
      <div
        ref={stageRef}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        className="rq-stage relative mx-auto h-[clamp(340px,54vw,560px)] max-w-[1440px] overflow-hidden border-y-2 border-[#151b5b]"
      >
        {/* Subtle vector rings */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          fill="none"
          className="pointer-events-none absolute top-[6%] left-[-8%] size-[46vw] max-w-[540px] max-h-[540px] text-[#151b5b]/15"
        >
          <circle cx="50" cy="50" r="49" stroke="currentColor" strokeWidth="0.25" />
          <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="0.25" />
        </svg>

        {/* Giant risograph background lettering */}
        <div
          aria-hidden="true"
          className="font-display pointer-events-none absolute top-[12%] left-4 leading-[0.84] font-black tracking-[-0.03em] text-[#2c4be0] uppercase sm:left-10"
          style={{ fontSize: "clamp(3.6rem, 12.2vw, 11.5rem)" }}
        >
          <span className="block">SUPERVISED</span>
          <span className="relative block">
            <span className="absolute inset-0 translate-x-[0.04em] translate-y-[0.04em] text-[#ff5a1f]">
              DISPATCH
            </span>
            <span className="rq-multiply relative text-[#2c4be0]">DISPATCH</span>
          </span>
        </div>

        {/* Crossing ink ribbons (pause on hover, cursor depth parallax) */}
        <div
          className="rq-rib rq-rib-ink"
          style={
            {
              ["--x" as string]: "48%",
              ["--y" as string]: "46%",
              ["--w" as string]: "165%",
              ["--r" as string]: "-9deg",
              ["--k" as string]: "-14",
            } as CSSProperties
          }
        >
          <RibbonMarquee
            text="ONE REPORT · EVERY PORTAL · HUMAN APPROVAL GATE · ZERO SILENT SUBMITS"
            duration={34}
          />
        </div>

        <div
          className="rq-rib bg-[var(--orange)] text-[#151b5b]"
          style={
            {
              ["--x" as string]: "52%",
              ["--y" as string]: "62%",
              ["--w" as string]: "165%",
              ["--r" as string]: "8deg",
              ["--k" as string]: "12",
            } as CSSProperties
          }
        >
          <RibbonMarquee
            text="CALL 112 FIRST · DETERMINISTIC MATCHING · VERIFIED PORTAL RECEIPTS"
            reverse
            duration={28}
          />
        </div>

        {/* Stage corner caption */}
        <div className="pointer-events-none absolute right-5 bottom-5 left-5 z-10 flex flex-wrap items-end justify-between gap-4 sm:right-10 sm:left-10">
          <span className="border-2 border-[#151b5b] bg-[var(--paper)] px-3 py-1 font-mono text-[11px] font-semibold uppercase">
            BEYOND THE BROWSER • 04 STAGE PIPELINE
          </span>
          <p className="max-w-[36ch] border-2 border-[#151b5b] bg-[var(--paper)]/95 px-3.5 py-2 text-[13px] font-medium text-[#151b5b]">
            Built for messy disaster portals that have no APIs—with strict mathematical scoring and a mandatory human
            pause before submit.
          </p>
        </div>
      </div>
    </section>
  );
}
