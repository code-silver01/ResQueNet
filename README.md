# RESQNET

**From emergency reports to human-approved coordinated rescue.**

RESQNET is a supervised browser-agent disaster coordination platform combining citizen incident intake, deterministic rule-based resource ranking, human-gated portal automation, multi-role NGO/District dispatch, and optional Raspberry Pi hardware alerting.

> **Safety Notice:** RESQNET does not dispatch real emergency services. Always dial **112** or your local disaster helpline first in a life-threatening emergency. Bundled directories and portals under `/portals/*` are **SIMULATED**.

---

## Overview & Problem Statement

During disasters, official advisories, rescue rosters, accessible shelter lists, hospital trauma statuses, and missing-person logs are fragmented across separate portals. Affected residents end up re-entering details manually, while agencies lack atomic coordination and transparent audit trails.

RESQNET solves this by collecting one verified intake report, ranking resources mathematically (never with an LLM), pre-filling portal forms visibly via Playwright, enforcing human approval gates, and broadcasting requests across NGOs and District Authority.

## Citizen, NGO & District Workflows

1. **Citizen (`/report`, `/citizen`):** Reports distress via text or ElevenLabs adaptive voice intake, verifies extracted fields & Medical Relay consent, triggers NGO broadcast (`RQ-XXXX`), and tracks the live countdown + NGO/District acceptance status.
2. **NGO Responder (`/ngo`, `/portals/ngo-response`):** Receives `BROADCAST` requests atomically (`NGO1`, `NGO2`, `NGO3`). First valid accept (web button or Raspberry Pi button) locks the request, queues a Playwright automation job (`PENDING` -> `RUNNING` -> `AWAITING_APPROVAL`), and submits only after supervisor **Approve**.
3. **District Authority (`/district`, `/demo`):** Automatically receives requests as `ESCALATED` when `NGO_RESPONSE_TIMEOUT_SEC` expires without an NGO accept, views audit logs, acknowledges escalations, and manages demo state.

## Emergency Request Lifecycle & Dispatch Logic

| Phase | States | Coordination Guarantee |
|---|---|---|
| Intake & Matching | `Reported` -> `Matched` -> `Awaiting approval` | Deterministic hard filters (capability + wheelchair accessibility for shelters) and 100-pt score |
| Multi-NGO Broadcast | `SUBMITTED` -> `BROADCAST` (`NEW` per NGO) | Authoritative `expires_at` clock; atomic conditional SQL update prevents dual NGO claims |
| Resolution / Escalation | `ACCEPTED` / `ESCALATED` -> `ACKNOWLEDGED` | Timed-out requests transition atomically to District Authority and trigger hardware `AMBER` packet prep |

## Tech Stack & Architecture

| Layer | Technology | Role in Repository |
|---|---|---|
| Frontend Framework | Next.js `16.4.6` (React `19.3.0`, TypeScript) | App Router pages, SSR auth checks, live dashboards |
| Styling & Motion | Tailwind CSS `4.3.3`, Motion `^14.14.0` | Risograph root poster (`/`), ambient light mode + dark mode consoles |
| Database | `better-sqlite3` (WAL SQLite) / `@libsql/client` (Turso) | 16 tables (incidents, requests, resources, agent_steps, missing_reports, medical_profiles...) |
| Browser Automation | Playwright `^1.65.1` | Visits directories, fills portal forms, captures screenshots, pauses for human Approve |
| AI Extraction & Triage | Google Gemini SDK `^0.24.1` | Incident schema extraction + voice distress classification (with local fallbacks) |
| Voice Synthesis | ElevenLabs SDK `^1.59.0` | Low-latency adaptive speech guidance (`eleven_turbo_v2_5`) |
| Hardware Client | Python 3 (gpiozero>=2.0, requests>=2.31.0, spidev>=3.6) | Raspberry Pi LED/buzzer/button client + read-only SX1278 LoRa probe |
| Dev Productivity | Husky `^9.1.7` + `tsx` | wHACKiest commit classifier hooks + automated PR-based README workflow |

## UI Routes & Backend APIs

- **UI Pages Detected (22):** `/`, `/agent/[incidentId]`, `/citizen`, `/dashboard`, `/demo`, `/district`, `/find`, `/landing`, `/login`, `/medical/[incidentId]`, `/ngo`, `/observability`, `/portals/admin`, `/portals/hospitals`, `/portals/ngo-response`, `/portals/registry/hospitals`, `/portals/registry/shelters`, `/portals/rescue`, `/portals/rescue/request`, `/portals/shelters`, `/portals/shelters/register`, `/report`
- **API Endpoints Detected (36):**
  - `/api/admin/requests`
  - `/api/agent/jobs/claim`
  - `/api/agent/run`
  - `/api/agent/status`
  - `/api/agent/submit`
  - `/api/auth/login`
  - `/api/auth/logout`
  - `/api/auth/me`
  - `/api/citizen/requests`
  - `/api/citizen/requests/[id]`
  - `/api/dashboard/data`
  - `/api/demo/flood`
  - `/api/demo/reset`
  - `/api/demo/sample-request`
  - `/api/demo/state`
  - `/api/device/accept`
  - `/api/device/event`
  - `/api/device/state`
  - `/api/district/requests`
  - `/api/incidents/[id]`
  - `/api/intake/confirm`
  - `/api/intake/extract`
  - `/api/medical/handover`
  - `/api/medical/profile`
  - `/api/missing/reports`
  - `/api/missing/search`
  - `/api/ngo/jobs/[id]`
  - `/api/ngo/requests`
  - `/api/observability/metrics`
  - `/api/portals/ngo-response`
  - `/api/portals/registry/hospitals`
  - `/api/portals/registry/shelters`
  - `/api/portals/rescue/request`
  - `/api/portals/shelters/register`
  - `/api/requests/[id]/status`
  - `/api/voice/triage-and-speak`
- **Core Backend Modules (20):** `src/lib/agent/loop.ts`, `src/lib/agent/tools.ts`, `src/lib/auth.ts`, `src/lib/coordination.ts`, `src/lib/db/index.ts`, `src/lib/db/schema.sql`, `src/lib/db/seed.ts`, `src/lib/fuzzyMatch.ts`, `src/lib/gemini.ts`, `src/lib/handover.ts`, `src/lib/haversine.ts`, `src/lib/locations.ts`, `src/lib/ml/queue.ts`, `src/lib/ml/types.ts`, `src/lib/observability/instrumentation.ts`, `src/lib/observability/store.ts`, `src/lib/priority.ts`, `src/lib/rateLimit.ts`, `src/lib/registriesData.ts`, `src/lib/scorer.ts`
- **Database Tables (16):** `incidents`, `requests`, `resources`, `agent_steps`, `missing_reports`, `medical_profiles`, `handovers`, `users`, `ngos`, `request_recipients`, `request_events`, `devices`, `automation_jobs`, `ml_analysis_jobs`, `incident_ml_analysis`, `api_request_metrics`

## Intelligence & ML Modules (Verified Repository Status)

| Module / Capability | Status | Location | Implementation Notes |
|---|---|---|---|
| LLM Incident Extraction | Implemented | `src/lib/gemini.ts` | Uses Gemini (`gemini-1.5-flash`, JSON output) to extract incident fields with deterministic `heuristicExtract()` fallback. |
| Adaptive Voice Distress Triage & TTS | Implemented | `src/app/api/voice/triage-and-speak/route.ts` | Classifies distress state (`SEVERE_PANIC`, `PANTING_SHOCK`, `CRITICAL_INJURY`, `DISTRESSED_CALM`), sets `voice_stability` (0.85–0.90), and synthesizes guidance via ElevenLabs (`eleven_turbo_v2_5`) with browser Web Speech fallback. |
| Deterministic Priority & Resource Matching | Implemented | `src/lib/priority.ts, src/lib/scorer.ts` | Rule-based additive priority scoring and 100-point Haversine/accessibility resource ranking (LLM never ranks). |
| Duplicate Emergency Detection ML Model | Implemented | `ml_models/duplicate_detector.pkl` | Implemented in `ml_models/duplicate_detector.pkl`. |
| Severity Prediction ML Model | Implemented | `ml_models/severity_predictor.pkl` | Implemented in `ml_models/severity_predictor.pkl`. |
| Anomaly Detection ML Model | Implemented | `ml_models/anomaly_detector.pkl` | Implemented in `ml_models/anomaly_detector.pkl`. |

## Raspberry Pi Hardware & LoRa Packet Status

- **Device Service:** `pi-device/resqnet_box.py` polls `GET /api/device/state` (Bearer token authenticated, `POLL_INTERVAL=1`s) and claims tickets on GPIO button press via `POST /api/device/accept`.
- **GPIO Pin Mapping:** `PIN_RED_LED=BCM 17`, `PIN_AMBER_LED=BCM 27`, `PIN_GREEN_LED=BCM 22`, `PIN_BUZZER=BCM 18`, `PIN_BUTTON=BCM 16`, `PIN_LORA_NSS=BCM 8`, `PIN_LORA_RESET=BCM 25`, `PIN_LORA_DIO0=BCM 24`.
- **LoRa / SX1278 Hardware Status:** Read-only SPI0 standby probe (`RegVersion 0x42`, SLEEP `0x80` / STANDBY `0x81`, **RF TRANSMISSION DISABLED**).
- **Escalation Packet Format:** Deterministic 7-field compact UTF-8 JSON (`request_id, incident, emergency, headcount, injuries, mobility, status`) checksummed with `CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF).` printed locally on escalation without transmitting RF.

## Installation, Configuration & Commands

```bash
npm install
npm run seed
npm run dev
```

### Available Scripts

| Command | Script |
|---|---|
| `npm run dev` | `next dev` |
| `npm run build` | `next build --webpack` |
| `npm run start` | `next start -H 0.0.0.0` |
| `npm run lint` | `eslint` |
| `npm run seed` | `tsx scripts/seed.ts` |
| `npm run agent` | `tsx scripts/agent-worker.ts` |
| `npm run test:e2e` | `tsx scripts/acceptance-tests.ts` |
| `npm run prepare` | `husky` |
| `npm run classify` | `tsx scripts/commit-classifier/cli.ts --mode analyze` |
| `npm run readme:generate` | `tsx scripts/readme-generator/cli.ts` |
| `npm run test:challenge1` | `tsx scripts/challenge1-tests.ts` |
| `npm run test:ml` | `tsx scripts/ml-tests.ts` |
| `npm run test:observability` | `tsx scripts/observability-tests.ts` |

### Environment Variables (Names Only — Never Commit Secrets)

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Google Gemini API Key (Optional; built-in heuristic parser fallback included) |
| `ELEVENLABS_API_KEY` | ElevenLabs Voice API Key (Optional; falls back to browser speech synthesis) |
| `ELEVENLABS_VOICE_ID` | Environment configuration value |
| `PLAYWRIGHT_HEADLESS` | Playwright execution mode (used by standalone `npm run agent` on presenter laptop) |
| `NEXT_PUBLIC_BASE_URL` | Public/base URL of the deployed or local RESQNET server |
| `BASE_URL` | Environment configuration value |
| `TURSO_DATABASE_URL` | Optional Hosted Database (Turso / LibSQL). If omitted, uses local SQLite `resqnet.db`. |
| `TURSO_AUTH_TOKEN` | Optional Hosted Database (Turso / LibSQL). If omitted, uses local SQLite `resqnet.db`. |
| `NGO_RESPONSE_TIMEOUT_SEC` | Multi-Role Coordination & Hardware Box Timers |
| `DEVICE_HOLD_SEC` | Environment configuration value |
| `SESSION_SECRET` | Auth & Token Secrets (generate strong random strings for production!) |
| `AGENT_TOKEN` | Environment configuration value |
| `DEVICE_TOKEN_NGO1` | Environment configuration value |
| `FORCE_HTTPS` | Enforce HTTPS on device/agent endpoints and secure cookies behind proxy |
| `SEED_CITIZEN_PASSWORD` | Seed User Passwords (if omitted, `npm run seed` generates random passwords and prints them once) |
| `SEED_NGO1_PASSWORD` | Environment configuration value |
| `SEED_NGO2_PASSWORD` | Environment configuration value |
| `SEED_NGO3_PASSWORD` | Environment configuration value |
| `SEED_DISTRICT_PASSWORD` | Environment configuration value |

## Repository Structure & Demo Notes

- **Top-Level Entries:** `.dockerignore`, `.env.local.example`, `.github/`, `.gitignore`, `.husky/`, `AGENTS.md`, `Dockerfile`, `README.md`, `eslint.config.mjs`, `ml_models/`, `next.config.ts`, `package-lock.json`, `package.json`, `pi-device/`, `postcss.config.mjs`, `public/`, `scripts/`, `src/`, `tsconfig.json`
- **Captured Agent Screenshots (`public/screenshots/`):** 0 file(s) currently present locally (excluded from git by `.gitignore` except `.gitkeep`).
- **Developer Productivity Integration:** Husky hooks active in `.husky/` (`npm run classify`); GitHub Actions README PR workflow at `.github/workflows/readme-generator.yml`.

## Recent Activity

- `a3bff04` (2026-12-02): whack: add custom SQLite application observability dashboard
- `148905d` (2026-12-02): unbreak: add cloud fallback when Chromium is unavailable on Render
- `a5ddb0d` (2026-12-02): unbreak: upgrade Docker image to Node 22 for better-sqlite3 ABI
- `61c6923` (2026-12-02): unbreak: fix Render port binding, slim container, and safe login JSON parsing
- `1dd94a4` (2026-12-02): brainwave: move ML severity, anomaly, and duplicate inference to Raspberry Pi 4

## Trust and safety

- A permanent banner directs users to **112 / local disaster helpline** first.
- The agent **never submits** without an explicit user approval.
- Every record is badged `OFFICIAL`, `USER-REPORTED` or `SIMULATED`, with an availability-confirmed flag and a last-checked time.
- The LLM only extracts structure from text. It does not rank resources, assign priority or claim availability.
- Medical data is stored locally, attached only with per-incident consent, and never scraped from third parties.
- MissingLink uses only public registry fields and never states that a person has been found; results are possible matches pending human verification.
- Real public pages are accessed read-only. Form submission only targets the bundled simulated portals.

## Roadmap

- Voice intake with real-time speech recognition and spoken read-back
- Cloud backend: managed auth, queues, notifications and a containerised browser worker
- Multilingual intake and responses for regional languages
- Flood-aware routing and live resource status feeds
- Fuller MissingLink and Medical Relay with formal consent and data-governance controls
- Adapters for additional portals and disaster types

## Contributing

Contributions are welcome. Please open an issue to discuss a change, keep new portal adapters isolated under `agent/`, and include tests for any scoring changes.

## License

Add a license of your choice (for example MIT) in a `LICENSE` file.

<!-- Generated cleanly from workspace facts on 2026-12-02 by scripts/readme-generator -->
