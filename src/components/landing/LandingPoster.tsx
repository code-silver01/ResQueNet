"use client";

/* Design adapted from the MIT-licensed Nightshift Astro template (c) its authors */

import { MotionConfig } from "motion/react";
import { Hero, Nav, SafetyStrip } from "./HeroAndNav";
import { RibbonStage } from "./RibbonStage";
import { EmergencyTimeline } from "./EmergencyTimeline";
import {
  FinalCta,
  Footer,
  GroundRulesSection,
  ReceiptSection,
  RolesSection,
} from "./ReceiptAndClosing";

const SCOPED_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@600;800;900&family=Schibsted+Grotesk:wght@400;500;600;700&family=Martian+Mono:wdth,wght@87.5,400;87.5,600&display=swap');

.rq-landing {
  --paper: #e8ecec;
  --ink: #151b5b;
  --blue: #2c4be0;
  --night: #0f1442;
  --orange: #ff5a1f;
  --sun: #ffc93c;
  --thermal: #fbfbf7;
  background: var(--paper);
  color: var(--ink);
  font-family: 'Schibsted Grotesk', ui-sans-serif, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.rq-landing ::selection { background: #ff5a1f; color: #151b5b; }
.rq-landing :focus-visible { outline: 2.5px solid #ff5a1f; outline-offset: 3px; border-radius: 6px; }
.rq-landing .font-display { font-family: 'Big Shoulders Display', ui-sans-serif, sans-serif; font-feature-settings: "tnum"; }
.rq-landing .font-mono { font-family: 'Martian Mono', ui-monospace, monospace; font-stretch: 87.5%; }

.rq-grain {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.08 0 0 0 0 0.1 0 0 0 0 0.35 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  opacity: .22;
}
.rq-halftone {
  background-image: radial-gradient(circle at center, currentColor 0 1.4px, transparent 1.6px);
  background-size: 7px 7px;
}
.rq-multiply { mix-blend-mode: multiply; }

/* Slipped plate CTA button */
.rq-btn { position: relative; isolation: isolate; background: none; color: #151b5b; transition: transform .45s cubic-bezier(.16,1,.3,1); }
.rq-btn::before, .rq-btn::after { content: ""; position: absolute; inset: 0; border-radius: inherit; transition: transform .45s cubic-bezier(.16,1,.3,1); }
.rq-btn::after { z-index: -1; background: #ff5a1f; }
.rq-btn::before { z-index: -2; background: #2c4be0; }
.rq-btn:hover::before, .rq-btn:focus-visible::before { transform: translate(5px, 5px); }
.rq-btn:hover { transform: translate(-2px, -2px); }
.rq-btn:active { transform: translate(1px, 1px); }
.rq-btn:active::before { transform: translate(1px, 1px); }

.rq-window { transition: fill .35s ease-out; }

@keyframes rq-sos-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: .28; }
}
.rq-sos-blink { animation: rq-sos-blink 1.4s ease-in-out infinite; }

.rq-zigzag {
  --z: 9px;
  mask:
    conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / calc(2 * var(--z)) var(--z) repeat-x,
    linear-gradient(#000 0 0) top / 100% calc(100% - var(--z) + 1px) no-repeat;
  -webkit-mask:
    conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / calc(2 * var(--z)) var(--z) repeat-x,
    linear-gradient(#000 0 0) top / 100% calc(100% - var(--z) + 1px) no-repeat;
}

.rq-underline {
  background: linear-gradient(currentColor, currentColor) left bottom / 0 2px no-repeat;
  transition: background-size .45s cubic-bezier(.16,1,.3,1);
}
.rq-underline:hover, .rq-underline:focus-visible { background-size: 100% 2px; }

/* Ink-ribbon marquees borrowed from Astro Association bubble-poster template */
.rq-stage { --mx: 0; --my: 0; }
.rq-rib {
  position: absolute;
  left: var(--x);
  top: var(--y);
  width: var(--w);
  height: clamp(46px, 7.2vw, 92px);
  transform: translate(-50%, -50%) translate(calc(var(--mx) * var(--k) * 1px), calc(var(--my) * var(--k) * 1px)) rotate(var(--r));
  transition: transform .7s cubic-bezier(.2,.8,.2,1), box-shadow .4s;
  overflow: hidden;
  border-top: 2px solid #151b5b;
  border-bottom: 2px solid #151b5b;
  box-shadow: 0 18px 40px -26px rgba(15, 20, 66, 0.55);
  display: flex;
  align-items: center;
}
.rq-rib:hover { box-shadow: 0 26px 60px -24px rgba(15, 20, 66, 0.7); z-index: 4; }
.rq-rib-ink { background: var(--ink); color: var(--paper); }

@keyframes rq-marq {
  to { transform: translateX(-50%); }
}
.rq-marq { display: flex; width: max-content; animation: rq-marq var(--d, 30s) linear infinite; }
.rq-rib:hover .rq-marq { animation-play-state: paused; }
.rq-marq-r { animation-direction: reverse; }

@media (prefers-reduced-motion: reduce) {
  .rq-landing *, .rq-landing *::before, .rq-landing *::after {
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    animation: none !important;
  }
}
`;

export default function LandingPoster() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="rq-landing relative min-h-screen overflow-x-clip bg-[var(--paper)] text-[var(--ink)]">
        <style dangerouslySetInnerHTML={{ __html: SCOPED_CSS }} />
        <div aria-hidden="true" className="rq-grain pointer-events-none fixed inset-0 z-[70]" />
        <SafetyStrip />
        <Nav />
        <main>
          <Hero />
          <RibbonStage />
          <EmergencyTimeline />
          <ReceiptSection />
          <GroundRulesSection />
          <RolesSection />
          <FinalCta />
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}
