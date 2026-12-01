"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template (c) its authors */

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { EASE_OUT, Mark, Reveal, Skyline, Stars, seeded } from "./primitives";
import { ROUTES } from "./constants";

const RECEIPT_LINES = [
  {
    label: "Official advisory read",
    value: "NDMA",
    title: "Reads public advisories read-only.",
    body: "Visits state and national disaster bulletins (with cached snapshot fallback) to extract active flood zones before matching resources.",
  },
  {
    label: "Shelters wheelchair check",
    value: "PASS (2/4)",
    title: "Accessibility is a hard gate.",
    body: "When mobility assistance is reported, non-wheelchair shelters are eliminated deterministically before any score calculation runs.",
  },
  {
    label: "Resource ranking score",
    value: "95 / 100",
    title: "The LLM never ranks.",
    body: "Scores combine capability fit (40), Haversine distance (30), accessibility (15), verification level (10), and freshness (5).",
  },
  {
    label: "Portal form pre-filled",
    value: "RQ-1234",
    title: "Fills the portal and halts.",
    body: "Playwright enters headcount, coordinates, injuries, and consented medical handover, captures a screenshot, and refuses to click submit alone.",
  },
  {
    label: "NGO broadcast + Pi box",
    value: "NGO1",
    title: "First valid accept wins atomically.",
    body: "NGO1's Raspberry Pi lights RED with buzzer. Button press or web Accept claims the ticket in one conditional SQLite/Turso transaction.",
  },
  {
    label: "Timeout fallback packet",
    value: "CRC 0x62F6",
    title: "No request silently drops.",
    body: "If nobody claims before the timer ends, requests escalate to District Authority and the Pi prepares a compact 7-field hex packet.",
  },
];

function Barcode() {
  const bars = useMemo(() => {
    const rand = seeded(77);
    return Array.from({ length: 46 }, (_, i) => ({
      id: i,
      w: 1 + Math.floor(rand() * 3.4),
      gap: 1 + Math.floor(rand() * 2.2),
    }));
  }, []);

  return (
    <div className="flex h-12 items-stretch justify-center" aria-hidden="true">
      {bars.map((bar) => (
        <span
          key={bar.id}
          className="bg-[var(--ink)]"
          style={{ width: bar.w, marginRight: bar.gap }}
        />
      ))}
    </div>
  );
}

export function ReceiptSection() {
  const reduced = useReducedMotion();
  const slotRef = useRef<HTMLDivElement>(null);
  const printed = useInView(slotRef, { once: true, amount: 0.2 });
  const [active, setActive] = useState(0);
  const [stamped, setStamped] = useState(false);
  const note = RECEIPT_LINES[active];

  return (
    <section id="slip" className="relative py-24 sm:py-32 lg:py-36">
      <div className="mx-auto grid max-w-[1320px] gap-14 px-5 sm:px-8 lg:grid-cols-[1fr_440px] lg:gap-20">
        <div className="lg:sticky lg:top-24 lg:self-start lg:pt-12">
          <p className="mb-3 font-mono text-[12px] font-semibold tracking-[0.06em] text-[#2c4be0] uppercase">
            TRANSPARENT AUDIT SLIP
          </p>
          <h2 className="font-display text-[clamp(3.4rem,7.2vw,6.8rem)] leading-[0.88] font-black tracking-[-0.015em] text-[#151b5b] uppercase">
            EVERY STEP, ONE RECEIPT.
          </h2>
          <p className="mt-6 max-w-[33rem] text-[clamp(1.04rem,1.35vw,1.2rem)] leading-[1.55] text-[#151b5b]/80">
            Nothing happens behind closed doors. Every portal read, wheelchair filter, screenshot, and NGO state change is
            stamped onto an auditable slip. Hover or click any line to inspect it.
          </p>

          <div className="relative mt-10 hidden min-h-[13rem] border-t-2 border-[#151b5b] pt-7 lg:block">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={active}
                initial={{ opacity: 0, x: -14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                transition={{ duration: 0.32, ease: EASE_OUT }}
              >
                <p className="font-mono text-[13px] text-[#151b5b]/70">
                  {note.label}: {note.value}
                </p>
                <h3 className="font-display mt-3 text-[clamp(2.2rem,3.3vw,3.1rem)] leading-[0.92] font-extrabold text-[#151b5b] uppercase">
                  {note.title}
                </h3>
                <p className="mt-3 max-w-[30rem] text-[17px] leading-[1.55] text-[#151b5b]/80">
                  {note.body}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* Printer slot feeding thermal receipt paper */}
        <div className="relative mx-auto w-full max-w-[440px]">
          <div className="relative z-10 h-7 rounded-[10px] bg-[var(--ink)] px-5 pt-3" aria-hidden="true">
            <div className="h-1.5 rounded-full bg-[var(--night)]" />
          </div>

          <div ref={slotRef} className="relative -mt-2.5 overflow-hidden px-3 pb-8">
            <motion.div
              className="relative"
              initial={reduced ? false : { y: "-101%" }}
              animate={printed || reduced ? { y: "0%" } : undefined}
              transition={{ duration: 2.5, ease: [0.5, 0, 0.25, 1] }}
            >
              <motion.div
                className="rq-zigzag relative origin-top bg-[var(--thermal)] px-6 pt-9 pb-12 text-[#151b5b] shadow-[0_24px_40px_-28px_rgba(15,20,66,0.55)] sm:px-8"
                animate={{ rotate: stamped ? -1.5 : 0.7 }}
                transition={{ duration: 0.85, ease: EASE_OUT }}
              >
                <div className="text-center">
                  <p className="font-display text-[34px] leading-none font-black uppercase">RESQNET</p>
                  <p className="mt-2 font-mono text-[12px] leading-[1.65] text-[#151b5b]/75">
                    Audit Slip • RQ-1234 (SIMULATED)
                    <br />
                    Sector 5 • 4 People • 1 Mobility
                    <br />
                    Medical Consent: ON
                  </p>
                </div>

                <div className="my-5 border-t-2 border-dashed border-[#151b5b]/35" />

                <ul className="space-y-1">
                  {RECEIPT_LINES.map((line, index) => {
                    const on = index === active;
                    return (
                      <li key={line.label}>
                        <button
                          type="button"
                          aria-expanded={on}
                          onPointerEnter={(e) => e.pointerType === "mouse" && setActive(index)}
                          onFocus={() => setActive(index)}
                          onClick={() => setActive(index)}
                          className="relative flex w-full items-baseline gap-2 rounded-[3px] px-2 py-2 text-left font-mono text-[13px] text-[#151b5b] sm:text-[14px]"
                        >
                          {on && (
                            <motion.span
                              layoutId="rq-highlighter"
                              aria-hidden="true"
                              className="rq-multiply absolute inset-0 -skew-x-6 rounded-[3px] bg-[var(--orange)]/80"
                              transition={{ type: "spring", stiffness: 460, damping: 38 }}
                            />
                          )}
                          <span className="relative">{line.label}</span>
                          <span
                            className="relative mb-1 flex-1 border-b-2 border-dotted border-[#151b5b]/35"
                            aria-hidden="true"
                          />
                          <span className="relative font-semibold">{line.value}</span>
                        </button>
                        <AnimatePresence initial={false}>
                          {on && (
                            <motion.p
                              className="overflow-hidden px-2 text-[14px] leading-[1.5] text-[#151b5b]/80 lg:hidden"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.35, ease: EASE_OUT }}
                            >
                              <span className="block pt-1 pb-3">
                                <strong className="font-semibold text-[#151b5b]">{line.title}</strong>{" "}
                                {line.body}
                              </span>
                            </motion.p>
                          )}
                        </AnimatePresence>
                      </li>
                    );
                  })}
                </ul>

                <div className="my-5 border-t-2 border-dashed border-[#151b5b]/35" />

                <div className="flex items-baseline justify-between px-2">
                  <span className="font-display text-[24px] font-extrabold uppercase">Approval Gate</span>
                  <span className="font-display text-[24px] font-extrabold uppercase">
                    {stamped ? "VERIFIED" : "PAUSED"}
                  </span>
                </div>
                <p className="mt-2 px-2 font-mono text-[11.5px] leading-[1.65] text-[#151b5b]/75">
                  Source badges: OFFICIAL / SIMULATED. Never writes &ldquo;dispatched&rdquo;.
                </p>

                <div className="mt-6">
                  <Barcode />
                  <p className="mt-2 text-center font-mono text-[11px] text-[#151b5b]/60">
                    In an emergency call 112 first.
                  </p>
                </div>

                {/* Human Approval Rubber Stamp */}
                <AnimatePresence>
                  {stamped && (
                    <motion.div
                      aria-hidden="true"
                      className="rq-multiply pointer-events-none absolute top-[38%] right-4 rotate-[-11deg] rounded-[10px] border-[3px] border-[var(--orange)] px-4 py-2 text-[var(--orange)]"
                      initial={{ opacity: 0, scale: 1.75 }}
                      animate={{ opacity: 0.94, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{ duration: 0.32, ease: [0.2, 0.9, 0.25, 1] }}
                    >
                      <p className="font-display text-[30px] leading-none font-black uppercase">APPROVED</p>
                      <p className="mt-1 font-mono text-[11px]">REF: NR-4220</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </motion.div>
          </div>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setStamped((s) => !s)}
              aria-pressed={stamped}
              className="rq-btn inline-flex h-[48px] items-center rounded-full px-6 text-[15px] font-semibold text-[#151b5b]"
            >
              {stamped ? "Clear approval stamp" : "Preview human Approve stamp"}
            </button>
          </div>
          <p className="sr-only" aria-live="polite">
            {stamped ? "Preview approval stamp applied to sample slip." : ""}
          </p>
        </div>
      </div>
    </section>
  );
}

                    const GROUND_RULES = [
                    {
                      line: "Never submits alone.",
                    body: "The browser agent populates portals, takes a full screenshot, and stops cold. An explicit human Approve click is mandatory on both citizen and NGO portals.",
  },
                    {
                      line: "Never ranks with AI.",
                    body: "Gemini parses unstructured text only. All resource scoring and wheelchair filtering are deterministic math you can inspect point by point.",
  },
                    {
                      line: "Never fakes rescue.",
                    body: "Permanent 112 safety notices appear across every screen. RESQNET never says 'rescue on the way' and marks unconfirmed portal replies as failed.",
  },
                    ];

                    export function GroundRulesSection() {
  return (
                    <section id="rules" className="relative py-20 sm:py-28">
                      <div className="mx-auto grid max-w-[1320px] gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.45fr] lg:gap-20">
                        <Reveal className="lg:sticky lg:top-24 lg:self-start lg:pt-3">
                          <p className="mb-3 font-mono text-[12px] font-semibold tracking-[0.06em] text-[#2c4be0] uppercase">
                            NON-NEGOTIABLE GUARDRAILS
                          </p>
                          <h2 className="text-[clamp(1.65rem,2.4vw,2.15rem)] leading-[1.15] font-semibold text-[#151b5b]">
                            Three ground rules, enforced in code.
                          </h2>
                          <p className="mt-4 max-w-[26rem] text-[17px] leading-[1.55] text-[#151b5b]/80">
                            Written into SQLite transactions, API status codes, and the Playwright worker loop—not left to prompt instructions.
                          </p>
                        </Reveal>

                        <ul className="space-y-10 sm:space-y-12">
                          {GROUND_RULES.map((rule, index) => (
                            <motion.li
                              key={rule.line}
                              initial="hidden"
                              whileInView="shown"
                              viewport={{ once: true, amount: 0.65 }}
                              className="border-t-2 border-[#151b5b] pt-5"
                            >
                              <p className="font-display relative inline-block text-[clamp(3.1rem,7.2vw,6.8rem)] leading-[0.88] font-black text-[#151b5b] uppercase">
                                <motion.span
                                  aria-hidden="true"
                                  className="rq-multiply absolute inset-x-[-0.06em] bottom-[0.08em] h-[0.34em] origin-left bg-[var(--orange)]"
                                  variants={{ hidden: { scaleX: 0 }, shown: { scaleX: 1 } }}
                                  transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.12 + index * 0.06 }}
                                />
                                <span className="relative">{rule.line}</span>
                              </p>
                              <p className="mt-4 max-w-[34rem] text-[17px] leading-[1.55] text-[#151b5b]/80">
                                {rule.body}
                              </p>
                            </motion.li>
                          ))}
                        </ul>
                      </div>
                    </section>
                    );
}

                    const ROLE_CARDS = [
                    {
                      name: "Citizen",
                    who: "File an emergency report once and watch live dispatch status.",
                    admit: "ROLE: CITIZEN",
                    target: ROUTES.citizen,
                    cta: "Login as Citizen",
                    perks: [
                    "Text or adaptive ElevenLabs voice intake",
                    "Editable fields + deterministic priority score",
                    "Medical handover consent + MissingLink",
                    "Live 1s countdown & escalation timeline",
                    ],
                    tone: "bg-[var(--thermal)] text-[#151b5b]",
  },
                    {
                      name: "NGO Responder",
                    who: "Claim broadcast alerts via Raspberry Pi box or web dashboard.",
                    admit: "ROLE: NGO1 / NGO2 / NGO3",
                    target: ROUTES.ngo,
                    cta: "Login as NGO",
                    perks: [
                    "Live NEW queue with seconds remaining",
                    "Physical Pi LED/buzzer heartbeat monitor",
                    "Atomic first-accept claim protection",
                    "Review & Approve Playwright screenshots",
                    ],
                    tone: "bg-[var(--orange)] text-[#151b5b]",
  },
                    {
                      name: "District Authority",
                    who: "Receive timed-out escalations, inspect timelines & control demos.",
                    admit: "ROLE: DISTRICT",
                    target: ROUTES.district,
                    cta: "Login as District",
                    perks: [
                    "ESCALATED queue after NGO timeout",
                    "Per-NGO broadcast history & audit logs",
                    "CRC-16/CCITT-FALSE packet telemetry",
                    "Access to /demo reset & sample triggers",
                    ],
                    tone: "bg-[var(--blue)] text-[#e8ecec]",
  },
                    ];

                    export function RolesSection() {
  return (
                    <section id="roles" className="relative py-20 sm:py-28">
                      <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
                        <Reveal>
                          <p className="mb-3 font-mono text-[12px] font-semibold tracking-[0.06em] text-[#2c4be0] uppercase">
                            ROLE-BASED ACCESS • THREE CONSOLES
                          </p>
                          <h2 className="font-display text-[clamp(3.3rem,7.2vw,6.8rem)] leading-[0.88] font-black text-[#151b5b] uppercase">
                            PICK YOUR CONSOLE.
                          </h2>
                          <p className="mt-4 max-w-[32rem] text-[17px] leading-[1.55] text-[#151b5b]/80">
                            Separate httpOnly role sessions let you open Citizen, NGO, and District tabs side by side on `/login`.
                          </p>
                        </Reveal>

                        <ul className="mt-12 space-y-5">
                          {ROLE_CARDS.map((card, index) => (
                            <motion.li
                              key={card.name}
                              className="group relative"
                              initial={{ opacity: 0, y: 36, rotate: index % 2 ? 1.4 : -1.4 }}
                              whileInView={{ opacity: 1, y: 0, rotate: 0 }}
                              viewport={{ once: true, amount: 0.35 }}
                              transition={{ duration: 0.85, ease: EASE_OUT, delay: index * 0.08 }}
                            >
                              <div
                                className={`relative flex flex-col overflow-hidden rounded-[18px] border-2 border-[#151b5b]/15 transition-transform duration-500 ease-[cubic-bezier(.16,1,.3,1)] group-hover:-rotate-[0.6deg] md:flex-row ${card.tone}`}
                              >
                                <div className="flex-1 p-7 sm:p-9">
                                  <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
                                    <h3 className="font-display text-[clamp(2.9rem,5vw,4.4rem)] leading-[0.86] font-black uppercase">
                                      {card.name}
                                    </h3>
                                    <p className="text-[15px] font-medium opacity-85">{card.who}</p>
                                  </div>
                                  <ul className="mt-6 grid gap-x-8 gap-y-2.5 text-[15px] sm:grid-cols-2">
                                    {card.perks.map((perk) => (
                                      <li key={perk} className="flex items-baseline gap-3">
                                        <span
                                          className="size-2 shrink-0 translate-y-[-2px] rounded-[2px] bg-current opacity-75"
                                          aria-hidden="true"
                                        />
                                        <span>{perk}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>

                                {/* Perforated Admit-One Ticket Stub */}
                                <div className="relative md:w-[270px]">
                                  <div
                                    aria-hidden="true"
                                    className="absolute inset-x-6 top-0 border-t-2 border-dashed border-current opacity-40 md:inset-x-auto md:inset-y-6 md:left-0 md:border-t-0 md:border-l-2"
                                  />
                                  <div className="flex h-full origin-top-left flex-col justify-between gap-6 p-7 transition-transform duration-500 ease-[cubic-bezier(.16,1,.3,1)] group-hover:rotate-[2.4deg] sm:p-9 md:pl-10">
                                    <div>
                                      <p className="font-mono text-[12px] font-semibold opacity-80">{card.admit}</p>
                                      <p className="mt-2 font-mono text-[13px] opacity-75">Route: {card.target}</p>
                                    </div>
                                    <a
                                      href={ROUTES.login}
                                      className="inline-flex h-11 items-center justify-center rounded-full border-2 border-current px-5 text-[15px] font-semibold text-current no-underline transition-colors duration-300 hover:border-[#151b5b] hover:bg-[#151b5b] hover:text-[#e8ecec]"
                                    >
                                      {card.cta} →
                                    </a>
                                  </div>
                                </div>

                                {/* Side circular ticket punches */}
                                <span
                                  aria-hidden="true"
                                  className="absolute top-[-14px] right-[256px] hidden size-7 rounded-full bg-[var(--paper)] md:block"
                                />
                                <span
                                  aria-hidden="true"
                                  className="absolute right-[256px] bottom-[-14px] hidden size-7 rounded-full bg-[var(--paper)] md:block"
                                />
                              </div>
                            </motion.li>
                          ))}
                        </ul>
                      </div>
                    </section>
                    );
}

                    export function FinalCta() {
  return (
                    <section className="px-3 pt-10 sm:px-5">
                      <div className="relative mx-auto min-h-[600px] max-w-[1400px] overflow-hidden rounded-[32px] bg-[var(--blue)] text-[var(--paper)] sm:min-h-[680px]">
                        <Stars count={44} seed={14} className="opacity-70" />

                        <motion.div
                          aria-hidden="true"
                          className="absolute top-[14%] right-[10%] hidden size-[clamp(90px,11vw,160px)] sm:block"
                          initial={{ y: 80 }}
                          whileInView={{ y: 0 }}
                          viewport={{ once: true, amount: 0.35 }}
                          transition={{ duration: 1.6, ease: EASE_OUT }}
                        >
                          <span className="absolute inset-0 rounded-full bg-[var(--orange)]" />
                          <span className="rq-halftone rq-multiply absolute inset-0 rounded-full text-[#0f1442]/35" />
                        </motion.div>

                        <div className="relative z-10 px-6 pt-16 sm:px-12 sm:pt-20 lg:px-16">
                          <div className="mb-5 inline-block rounded-full border-2 border-[#151b5b] bg-[var(--sun)] px-4 py-1 font-mono text-[11px] font-semibold text-[#151b5b] uppercase">
                            IN AN EMERGENCY CALL 112 FIRST. RESQNET DOES NOT DISPATCH RESCUE.
                          </div>

                          <h2 className="font-display max-w-[12ch] text-[clamp(4rem,10vw,9rem)] leading-[0.86] font-black uppercase">
                            OPEN RESQNET TODAY.
                          </h2>
                          <p className="mt-6 max-w-[33rem] text-[clamp(1.04rem,1.35vw,1.2rem)] leading-[1.55] text-[#e8ecec]/85">
                            Run the citizen workflow, test the NGO Playwright worker, inspect District escalations, or pair a Raspberry Pi
                            hardware box in minutes.
                          </p>

                          <div className="mt-9 flex flex-wrap items-center gap-5">
                            <a
                              href={ROUTES.login}
                              className="rq-btn inline-flex h-[52px] items-center rounded-full px-8 text-[17px] font-semibold text-[#151b5b] no-underline"
                            >
                              Open RESQNET →
                            </a>
                            <a
                              href={ROUTES.portals}
                              className="rq-underline text-[16px] font-semibold text-[#e8ecec] no-underline"
                            >
                              Explore SIMULATED Portals
                            </a>
                          </div>
                        </div>

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[27%] min-h-[150px]">
                          <Skyline lit={0.45} body="#0f1442" className="absolute inset-0 h-full w-full" />
                        </div>
                      </div>
                    </section>
                    );
}

                    export function Footer() {
  return (
                    <footer className="px-5 pt-20 pb-10 text-[#151b5b] sm:px-8">
                      <div className="mx-auto max-w-[1320px]">
                        <div className="grid gap-10 md:grid-cols-[1.5fr_repeat(3,1fr)]">
                          <div className="flex items-start gap-3">
                            <Mark className="size-10 shrink-0" />
                            <div className="space-y-2">
                              <p className="max-w-[20rem] text-[15px] leading-[1.5] text-[#151b5b]/80">
                                Supervised browser-agent disaster coordination with human-in-the-loop safety gates.
                              </p>
                              <p className="font-mono text-[11px] font-semibold text-[#151b5b]">
                                IN AN EMERGENCY CALL 112 FIRST. RESQNET DOES NOT DISPATCH RESCUE.
                              </p>
                            </div>
                          </div>

                          <div>
                            <p className="text-[15px] font-semibold">Consoles</p>
                            <ul className="mt-3 space-y-2 text-[15px]">
                              <li>
                                <a href={ROUTES.login} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Role Login (/login)
                                </a>
                              </li>
                              <li>
                                <a href={ROUTES.citizen} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Citizen Tracker (/citizen)
                                </a>
                              </li>
                              <li>
                                <a href={ROUTES.ngo} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  NGO Dashboard (/ngo)
                                </a>
                              </li>
                              <li>
                                <a href={ROUTES.district} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  District Authority (/district)
                                </a>
                              </li>
                            </ul>
                          </div>

                          <div>
                            <p className="text-[15px] font-semibold">Workflow</p>
                            <ul className="mt-3 space-y-2 text-[15px]">
                              <li>
                                <a href={ROUTES.report} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Incident Intake (/report)
                                </a>
                              </li>
                              <li>
                                <a href={ROUTES.demo} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Demo Control (/demo)
                                </a>
                              </li>
                              <li>
                                <a href={ROUTES.portals} className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Simulated Portals
                                </a>
                              </li>
                            </ul>
                          </div>

                          <div>
                            <p className="text-[15px] font-semibold">Navigation</p>
                            <ul className="mt-3 space-y-2 text-[15px]">
                              <li>
                                <a href="#top" className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Back to top
                                </a>
                              </li>
                              <li>
                                <a href="#emergency" className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  One emergency
                                </a>
                              </li>
                              <li>
                                <a href="#slip" className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  The slip
                                </a>
                              </li>
                              <li>
                                <a href="#rules" className="rq-underline text-[#151b5b]/80 no-underline hover:text-[#151b5b]">
                                  Ground rules
                                </a>
                              </li>
                            </ul>
                          </div>
                        </div>

                        {/* Misregistered hover-slipping giant poster wordmark */}
                        <div aria-hidden="true" className="group relative mt-16 select-none">
                          <p className="font-display absolute inset-0 text-center text-[clamp(4.6rem,20vw,19.5rem)] leading-[0.82] font-black tracking-[-0.02em] text-[var(--orange)] uppercase transition-transform duration-700 ease-[cubic-bezier(.16,1,.3,1)] group-hover:translate-x-[0.05em] group-hover:translate-y-[0.04em]">
                            RESQNET
                          </p>
                          <p className="font-display rq-multiply relative text-center text-[clamp(4.6rem,20vw,19.5rem)] leading-[0.82] font-black tracking-[-0.02em] text-[#151b5b] uppercase">
                            RESQNET
                          </p>
                        </div>

                        <div className="mt-8 flex flex-wrap justify-between gap-4 border-t-2 border-[#151b5b] pt-5 text-[13px] text-[#151b5b]/75">
                          <p>RESQNET • Supervised Browser-Agent Coordination MVP (SIMULATED).</p>
                          <p>Design adapted from the MIT-licensed Nightshift Astro template (c) its authors.</p>
                        </div>
                      </div>
                    </footer>
                    );
}
