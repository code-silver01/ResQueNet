"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template (c) its authors */

import { useMemo, type ReactNode } from "react";
import { motion } from "motion/react";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

// Deterministic PRNG so server render and client hydration draw identical skylines, stars & barcodes.
export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.8, ease: EASE_OUT, delay }}
    >
      {children}
    </motion.div>
  );
}

// Misregistered life-buoy ring: orange ink ring with a cobalt blue ring printed slightly off, multiply-blended.
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle cx="16" cy="18" r="10.5" fill="none" stroke="#ff5a1f" strokeWidth="5.5" />
      <circle
        cx="20.5"
        cy="15"
        r="10.5"
        fill="none"
        stroke="#2c4be0"
        strokeWidth="5.5"
        className="rq-multiply"
      />
    </svg>
  );
}

export function PrimaryButton({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <a
      href={href}
      className={`rq-btn inline-flex h-[52px] items-center justify-center gap-3 rounded-full px-7 text-[17px] font-semibold text-[#151b5b] no-underline ${className ?? ""}`}
    >
      {children}
    </a>
  );
}

export interface Building {
  x: number;
  w: number;
  h: number;
  step: number;
}

export interface CityWindow {
  id: number;
  x: number;
  y: number;
  threshold: number;
}

export const CITY_W = 1200;
export const CITY_H = 360;
const WIN_W = 9;
const WIN_H = 12;

function buildCity() {
  const rand = seeded(42);
  const buildings: Building[] = [];
  const windows: CityWindow[] = [];
  let x = -10;
  while (x < CITY_W) {
    const w = 64 + Math.round(rand() * 70);
    const h = 120 + Math.round(rand() * 200);
    buildings.push({ x, w, h, step: rand() > 0.6 ? 14 + Math.round(rand() * 18) : 0 });
    const cols = Math.floor((w - 18) / 20);
    const rows = Math.floor((h - 34) / 26);
    const offset = (w - cols * 20 + 20 - WIN_W) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        windows.push({
          id: windows.length,
          x: x + offset + c * 20,
          y: CITY_H - h + 24 + r * 26,
          threshold: rand(),
        });
      }
    }
    x += w + 6;
  }
  const target = buildings[Math.floor(buildings.length * 0.58)];
  const agent = windows
    .filter((win) => win.x > target.x && win.x < target.x + target.w)
    .sort((a, b) => a.y - b.y)[2];
  return { buildings, windows, agent };
}

export const CITY = buildCity();

export function Skyline({
  lit,
  stagger = false,
  blinkSos = false,
  body = "#0f1442",
  on = "#ffc93c",
  off = "#1d2466",
  className,
}: {
  lit: number;
  stagger?: boolean;
  blinkSos?: boolean;
  body?: string;
  on?: string;
  off?: string;
  className?: string;
}) {
  const { buildings, windows, agent } = CITY;
  const rects = useMemo(
    () =>
      windows.map((win) =>
        win.id === agent.id ? null : (
          <rect
            key={win.id}
            x={win.x}
            y={win.y}
            width={WIN_W}
            height={WIN_H}
            className="rq-window"
            fill={win.threshold < lit ? on : off}
            style={stagger ? { transitionDelay: `${(win.threshold * 1.5).toFixed(2)}s` } : undefined}
          />
        )
      ),
    [windows, agent.id, lit, stagger, on, off]
  );

  return (
    <svg
      viewBox={`0 0 ${CITY_W} ${CITY_H}`}
      preserveAspectRatio="xMidYMax slice"
      className={className}
      aria-hidden="true"
    >
      {buildings.map((b) => (
        <g key={b.x} fill={body}>
          <rect x={b.x} y={CITY_H - b.h} width={b.w} height={b.h} />
          {b.step > 0 && (
            <rect
              x={b.x + b.w * 0.25}
              y={CITY_H - b.h - b.step}
              width={b.w * 0.5}
              height={b.step + 1}
            />
          )}
        </g>
      ))}
      {rects}
      <rect
        x={agent.x - 1}
        y={agent.y - 1}
        width={WIN_W + 2}
        height={WIN_H + 2}
        fill="#ff5a1f"
        className={blinkSos ? "rq-sos-blink" : undefined}
      />
    </svg>
  );
}

export const AGENT_POS = {
  left: ((CITY.agent.x + WIN_W / 2) / CITY_W) * 100,
  top: ((CITY.agent.y + WIN_H / 2) / CITY_H) * 100,
};

export function Stars({
  count = 70,
  seed = 9,
  className,
}: {
  count?: number;
  seed?: number;
  className?: string;
}) {
  const stars = useMemo(() => {
    const rand = seeded(seed);
    return Array.from({ length: count }, (_, i) => ({
      id: i,
      left: Number((rand() * 100).toFixed(3)),
      top: Number((rand() * 70).toFixed(3)),
      size: rand() > 0.85 ? 4 : rand() > 0.5 ? 2.5 : 1.5,
    }));
  }, [count, seed]);

  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${className ?? ""}`}>
      {stars.map((s) => (
        <span
          key={s.id}
          className="absolute rounded-full bg-[var(--paper)]"
          style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size }}
        />
      ))}
    </div>
  );
}
