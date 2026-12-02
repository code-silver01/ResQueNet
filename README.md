# RESQNET

**From emergency reports to coordinated rescue—across web portals, NGO workflows, edge Raspberry Pi hardware, local ML inference, and built-in observability.**

RESQNET is an emergency-response coordination platform that converts citizen distress text or live voice calls into structured, rule-scored incidents, broadcasts alerts simultaneously to responding NGOs, escalates timed-out requests to District Command, delegates portal form automation to a human-approved Playwright worker, runs edge ML advisory inference on a Raspberry Pi 4, and monitors real-time API telemetry inside a SQLite-backed observability dashboard.

> **Important Safety Notice:** RESQNET is an academic/hackathon coordination prototype and **does not replace official emergency services**. In a real emergency, dial **112** or your local disaster helpline immediately. All bundled portals, rescue teams, shelters, and hospital listings are simulated for demonstration and testing.

---

## Table of Contents

- [Core Capabilities](#core-capabilities)
- [End-to-End Architecture](#end-to-end-architecture)
- [Citizen, NGO, and District Workflows](#citizen-ngo-and-district-workflows)
- [Adaptive Voice Triage & Priority Scoring](#adaptive-voice-triage--priority-scoring)
- [Raspberry Pi 4 Hardware Box & Edge ML Inference](#raspberry-pi-4-hardware-box--edge-ml-inference)
- [Custom SQLite Application Observability](#custom-sqlite-application-observability)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Getting Started (Local Development)](#getting-started-local-development)
- [Configuration & Environment Variables](#configuration--environment-variables)
- [Testing & Verification](#testing--verification)
- [Deployment Notes (Docker & Render)](#deployment-notes-docker--render)
- [Developer Tooling (Commit Classifier & README Generator)](#developer-tooling-commit-classifier--readme-generator)
- [Limitations](#limitations)

---

## Core Capabilities

| Capability | Route / Entry Point | Description |
|---|---|---|
| **Incident Intake & Voice Triage** | `/report`, `/api/intake/*`, `/api/voice/triage-and-speak` | Free-text or Web Speech voice distress capture with Gemini extraction, heuristic fallback, and ElevenLabs adaptive spoken response. |
| **Supervised Browser Agent** | `/agent/[incidentId]`, `npm run agent` | Deterministic `RescueMatch` scoring (`scoreResource`), Playwright Chromium navigation, screenshot capture, and mandatory human approval gate before submission. |
| **Multi-Role Dispatch** | `/citizen`, `/ngo`, `/district`, `/dashboard` | Simultaneous broadcast to `NGO1`, `NGO2`, `NGO3`; SQL-atomic first-accept wins; automatic timeout escalation (`60s` default) to District Command. |
| **Raspberry Pi 4 Alert Box** | `pi-device/resqnet_box.py`, `/api/device/*` | Physical GPIO Red/Amber/Green LEDs, buzzer, hardware accept button, and standby SX1278 LoRa CRC-16 packet formatter. |
| **Raspberry Pi 4 Edge ML Engine** | `pi-device/ml_worker.py`, `pi-device/ml_engine.py` | Asynchronous polling worker executing 3 pre-trained `scikit-learn` `.pkl` models + 8 deterministic field conflict checks off the web host. |
| **Custom SQLite Observability** | `/observability`, `/api/observability/metrics` | Built-in API telemetry (`api_request_metrics`) tracking rolling RPM, 4xx/5xx error rates, mean & nearest-rank P95 latency, normalized endpoints, and 5-minute active devices. |
| **Secondary Relief Modules** | `/find`, `/medical/[incidentId]` | **MissingLink** fuzzy registry search (`needs verification`) and consent-gated **Medical Relay** one-page handover. |

---

## End-to-End Architecture

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ Next.js 16 Frontend & API (App Router, React 19, TypeScript, Tailwind 4)  │
│  • Citizen (/report, /citizen, /agent/[incidentId])                       │
│  • NGO (/ngo)  • District (/district, /demo)  • Observability (/observability)
└──────────┬──────────────────────────────┬─────────────────────────────────┘
           │                              │ SQLite (better-sqlite3) / Turso (@libsql/client)
           │ Bearer AGENT_TOKEN           ▼
           │                   ┌─────────────────────────────────────────────┐
           │                   │ Authority DB (incidents, requests, devices, │
           │                   │ request_recipients, automation_jobs,        │
           │                   │ ml_analysis_jobs, incident_ml_analysis,     │
           │                   │ api_request_metrics)                        │
           │                   └──────────┬──────────────────────────────────┘
           ▼                              │ Bearer DEVICE_TOKEN_NGO1
┌───────────────────────────┐             ▼
│ Laptop Playwright Worker  │  ┌─────────────────────────────────────────────┐
│  • scripts/agent-worker.ts│  │ Raspberry Pi 4 (Two Independent Daemons)    │
│  • Opens visible Chromium │  │  1. resqnet_box.py -> GPIO LEDs/Button/LoRa │
│  • Halts AWAITING_APPROVAL│  │  2. ml_worker.py + ml_engine.py             │
└───────────────────────────┘  │     Runs all 6 .pkl artifacts asynchronously │
                               └─────────────────────────────────────────────┘
```

---

## Citizen, NGO, and District Workflows

1. **Report & Confirm (`/report` → `/api/intake/confirm`):**
   - Citizens submit plain-text or voice emergency descriptions.
   - `computePriority()` in [src/lib/priority.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/lib/priority.ts) computes a deterministic `0–15` score from hazard exposure, mobility needs, medical urgency, vulnerable demographics, and headcount.
   - Confirming persists nullable optional field indicators (`injured_count`, `trapped_count`, `water_level`, `fire_spreading`, `structural_damage`, `unconscious`, `vehicles_involved`) without inventing defaults, immediately enqueues an ML analysis job, and broadcasts to `NGO1`, `NGO2`, and `NGO3`.
2. **Atomic NGO Acceptance (`/ngo` → `/api/ngo/requests/[id]/accept`):**
   - Only the first valid NGO update (`WHERE status = 'BROADCAST' AND expires_at > now`) wins the request (`200 OK`); competing NGOs receive `409 Conflict` (`CLAIMED_BY_OTHER`).
   - Acceptance enqueues a Playwright `automation_jobs` record (`PENDING`).
3. **Human-Gated Portal Automation (`npm run agent`):**
   - [scripts/agent-worker.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/scripts/agent-worker.ts) claims `PENDING` jobs, inspects `/portals/rescue` and `/portals/shelters`, scores options via `scoreResource()`, populates `/portals/ngo-response`, captures a screenshot, and pauses at `AWAITING_APPROVAL` until an NGO operator clicks **Approve Submission**.
   - On headless cloud deployments without Chromium (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`), server-side [src/lib/agent/loop.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/lib/agent/loop.ts) automatically falls back to deterministic database scoring and direct confirmation so citizen workflows never stall.
4. **Escalation & District Command (`/district`):**
   - If `NGO_RESPONSE_TIMEOUT_SEC` (`60s` default) expires with zero acceptances, `expireDueRequests()` transitions the request to `ESCALATED` for District acknowledgement (`POST /api/district/requests/[id]/acknowledge`).

---

## Adaptive Voice Triage & Priority Scoring

* **Speech Capture:** [src/components/VoiceIntakeModal.tsx](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/components/VoiceIntakeModal.tsx) transcribes live speech via browser `SpeechRecognition` / `webkitSpeechRecognition` (or sample distress prompts).
* **Emotional Classification:** [src/app/api/voice/triage-and-speak/route.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/app/api/voice/triage-and-speak/route.ts) uses `gemini-1.5-flash` (with offline regex/keyword fallback `heuristicVoiceTriage()`) to classify distress into states (`DROWNING_EMERGENCY`, `PANTING_SHOCK` / `SEVERE_PANIC`, `CRITICAL_INJURY`, `DISTRESSED_CALM`) and pre-fill structured intake fields.
* **ElevenLabs Adaptive Synthesis:** Uses `eleven_turbo_v2_5` (Rachel voice `21m00Tcm4TlvDq8ikWAM`) with elevated `stability` (`0.85–0.90`), `similarity_boost: 0.85`, low `style: 0.15`, and `use_speaker_boost: true` for calm pacing during panic; falls back cleanly to browser `window.speechSynthesis` (`rate = 0.95`).
* **Strict Rule Boundary:** LLMs and ML models **never** replace `computePriority()` or override emergency dispatch ordering.

---

## Raspberry Pi 4 Hardware Box & Edge ML Inference

All ML inference executes **exclusively on the Raspberry Pi 4**—never on the Next.js website host:

1. **GPIO Alert & Standby LoRa Daemon ([pi-device/resqnet_box.py](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/pi-device/resqnet_box.py)):**
   - Polls `GET /api/device/state` every 1s using SHA-256 hashed Bearer `DEVICE_TOKEN`.
   - Controls Red/Amber/Green LEDs (`GPIO 17/27/22`), buzzer (`GPIO 18`), and physical accept button (`GPIO 16` → `POST /api/device/accept`).
   - On escalation (`AMBER`), verifies `SX1278` LoRa SPI hardware readiness and formats the 7-field CRC-16/CCITT-FALSE standby packet.
2. **Edge ML Worker ([pi-device/ml_worker.py](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/pi-device/ml_worker.py) & [pi-device/ml_engine.py](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/pi-device/ml_engine.py)):**
   - Loads all 6 artifacts in `ml_models/` **once at startup** (`numpy` + `scikit-learn` + `joblib`, no `pandas` required):
     - **Severity Predictor (`severity_predictor.pkl`):** `OneHotEncoder` + 300-tree `RandomForestClassifier` predicting `Critical` / `High` / `Medium` / `Low` + class probabilities (synthetic held-out prototype accuracy: `89.5%`).
     - **Statistical Anomaly Detector (`anomaly_detector.pkl`, `anomaly_features.pkl`):** 200-tree `IsolationForest` (`contamination=0.05`) over 8 numeric fields (synthetic prototype accuracy `94.6%`, anomaly precision/recall `46%`), kept **strictly separate** from 8 deterministic field conflict checks (`NEGATIVE_*`, `TRAPPED_EXCEEDS_PEOPLE`, `INJURED_EXCEEDS_PEOPLE`, `INVALID_WATER_LEVEL`, `UNCONSCIOUS_WITH_ZERO_INJURIES`).
     - **Duplicate Detector (`duplicate_detector.pkl`, `duplicate_vectorizer.pkl`, `duplicate_config.pkl`):** 367-term TF-IDF (`1,2`-grams) + 300-tree `RandomForestClassifier` over cosine similarity, fuzzy text match, location proximity (`<= 0.5 km` or normalized string), incident type match, and time delta (`threshold = 0.3`; synthetic prototype accuracy `76.7%`, precision `94.4%`, recall `56.7%`).
   - Polls `GET /api/device/ml/jobs/next`, analyzes every confirmed incident regardless of NGO acceptance, preserves missing optional inputs inside `unavailable_features` without triggering false validation conflicts, and posts results to `POST /api/device/ml/jobs/[id]/result`.

Deploy to a Raspberry Pi 4 from Windows PowerShell:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-pi-ml.ps1 -PiHost "pi@raspberrypi.local" -BackendUrl "https://your-resqnet-host" -DeviceToken "<DEVICE_TOKEN>"
```
See [pi-device/README.md](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/pi-device/README.md) and [pi-device/README-ML.md](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/pi-device/README-ML.md) for wiring and systemd service commands.

---

## Custom SQLite Application Observability

RESQNET includes an integrated, zero-external-dependency observability system at **`/observability`**:

* **Instrumentation (`withMetrics` in [src/lib/observability/instrumentation.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/lib/observability/instrumentation.ts)):** Wraps all 44 application API route files (`45` handlers), measures monotonic execution time (`process.hrtime.bigint()`), captures exact final HTTP status codes (recording uncaught errors as `500` without altering propagation), collapses dynamic IDs into `[id]`, excludes `/api/observability/metrics`, and never records bodies, headers, tokens, or PII.
* **Storage ([src/lib/observability/store.ts](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/src/lib/observability/store.ts)):** Persists telemetry into `api_request_metrics` inside SQLite/Turso with timestamp/endpoint indexes and throttled **7-day retention pruning**.
* **Metrics Exposed (`GET /api/observability/metrics`):**
  - Rolling Requests per Minute & Total Requests (`5m` / `15m` / `1h` / `6h` / `24h` windows)
  - Failed Requests (`>= 400`) split between `4xx` Client Errors and `5xx` Server Errors
  - Error Rate Percentage (`(failed / total) * 100`)
  - Arithmetic Mean & Nearest-Rank **P95** Response Latency (`ceil(0.95 * N)`)
  - Distinct Active Authenticated Devices (`devices.last_seen_at` within the last 5 minutes)
  - Normalized Endpoint Request & Error Breakdown + Time-Series Charts

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `5`, Tailwind CSS `4.3.3`, `motion`, `lucide-react` |
| **Backend & Auth** | Next.js Node Route Handlers, `crypto.scryptSync` + HMAC-SHA256 role cookies, SHA-256 `devices.token_hash` |
| **Database** | SQLite via `better-sqlite3` (`^13.2.0`, Node `>=22`) locally; hosted Turso/LibSQL via `@libsql/client` (`^0.18.0`) |
| **Voice & Extraction** | `@google/generative-ai` (`gemini-1.5-flash`), `elevenlabs` (`eleven_turbo_v2_5`), Web Speech API |
| **Browser Automation** | `playwright` (`^1.65.1`) standalone worker (`tsx`) + server cloud fallback |
| **Edge Hardware & ML** | Python 3, `gpiozero`, `spidev`, `requests`, `scikit-learn`, `joblib`, `numpy` |
| **Dev Productivity** | `husky` (`^9.1.7`) commit classification hooks + GitHub Actions README generator |

---

## Project Structure

```text
ResQueNet/
├── ml_models/                  # 6 pre-trained scikit-learn .pkl model/config artifacts
├── pi-device/                  # Raspberry Pi 4 GPIO alert daemon + local ML engine/worker
├── scripts/
│   ├── agent-worker.ts         # Standalone Playwright Chromium worker (`npm run agent`)
│   ├── seed.ts                 # Database migration + credential seeding (`npm run seed`)
│   ├── acceptance-tests.ts     # End-to-end coordination tests (`npm run test:e2e`)
│   ├── ml-tests.ts             # Pi ML engine & job queue tests (`npm run test:ml`)
│   ├── observability-tests.ts  # SQLite observability tests (`npm run test:observability`)
│   ├── challenge1-tests.ts     # Commit classifier & README generator tests (`npm run test:challenge1`)
│   ├── deploy-pi-ml.ps1        # Windows SCP/SSH deployment script for Raspberry Pi 4
│   ├── commit-classifier/      # wHACKiest Husky pre-commit / commit-msg classifier
│   └── readme-generator/       # GitHub Actions architectural analyzer
├── src/
│   ├── app/                    # Pages (/report, /citizen, /ngo, /district, /dashboard, /observability, /portals/*)
│   │   └── api/                # 45 instrumented route handlers + /api/observability/metrics
│   ├── components/             # Navbar, VoiceIntakeModal, MlAdvisoryCard, status/trust badges
│   └── lib/
│       ├── agent/              # Playwright loop, tools, cloud fallback
│       ├── db/                 # Unified SQLite/Turso adapter, schema.sql, seed.ts
│       ├── ml/                 # Pi ML job queue (`queue.ts`, `types.ts`) — zero host ML inference
│       ├── observability/      # `withMetrics` instrumentation & SQLite telemetry store
│       ├── auth.ts             # Multi-role cookies, scrypt verification, device/agent Bearer auth
│       ├── coordination.ts     # Simultaneous broadcast, atomic NGO accept, 60s escalation
│       ├── priority.ts         # Deterministic computePriority()
│       └── scorer.ts           # Deterministic RescueMatch resource scoring
├── Dockerfile                  # Lightweight Node 22 Bookworm container for cloud deployment
└── package.json
```

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js `>= 22`** (`better-sqlite3@13.2.0` requires Node 22+)
- **Python `3.10+`** (optional locally for running `pi-device/ml_engine.py` or `npm run test:ml`)

### Installation & Startup

```powershell
git clone https://github.com/code-silver01/ResQueNet.git
cd ResQueNet
npm install
npx playwright install chromium
Copy-Item .env.local.example .env.local
```

Configure passwords, secrets, and optional API keys inside `.env.local`, then seed and run:

```powershell
# Terminal 1 — Web application (http://localhost:3000)
npm run seed
npm run dev

# Terminal 2 — Optional standalone Playwright browser worker (for NGO Portal Auto-Fill)
npm run agent
```

Log in at `http://localhost:3000/login` using the seeded usernames (`citizen1`, `ngo1`, `ngo2`, `ngo3`, `district1`) with the passwords configured in `.env.local` (or printed once by `npm run seed`). Visit `http://localhost:3000/observability` to inspect real-time SQLite telemetry.

---

## Configuration & Environment Variables

See [.env.local.example](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/.env.local.example) for the complete template:

| Variable | Purpose | Default / Notes |
|---|---|---|
| `GEMINI_API_KEY` | Incident extraction & voice triage LLM | Optional (built-in deterministic heuristic fallback) |
| `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICE_ID` | Adaptive emergency voice synthesis | Optional (falls back to browser `speechSynthesis`) |
| `SESSION_SECRET` | HMAC-SHA256 cookie signing secret | Set a 32+ char secret in production |
| `AGENT_TOKEN` | Bearer token for `npm run agent` | Required by `/api/agent/jobs/*` |
| `DEVICE_TOKEN_NGO1` | Bearer token for Raspberry Pi device | Stored SHA-256 hashed in `devices` |
| `SEED_*_PASSWORD` | Passwords for `citizen1`, `ngo1..3`, `district1` | Synced into `users` on `seedDatabase()` |
| `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` | Hosted LibSQL/Turso database | Optional; falls back to local `resqnet.db` |
| `NGO_RESPONSE_TIMEOUT_SEC` | Seconds before unaccepted broadcast escalates | `60` |
| `DEVICE_HOLD_SEC` | Hold time for GREEN/AMBER Pi LED states | `30` |
| `FORCE_HTTPS` | Require HTTPS on device/agent routes | `false` (`true` behind TLS proxy) |

---

## Testing & Verification

| Script | Purpose |
|---|---|
| `npm run test:observability` | Validates SQLite `api_request_metrics` capture, 4xx/5xx separation, P95 calculation, self-exclusion, active devices, and 7-day retention |
| `npm run test:ml` | Tests Pi Python `ml_engine.py` across all 6 `.pkl` artifacts, job claiming, idempotency, stale lease recovery, and zero website ML inference |
| `npm run test:challenge1` | Tests wHACKiest commit classifier rules, sensitive-file exclusion, and README generator analyzer |
| `npm run test:e2e` | End-to-end live server broadcast, atomic NGO race acceptance, timeout escalation, and agent approval gates |
| `npm run build` | Production Next.js webpack + TypeScript verification |

---

## Deployment Notes (Docker & Render)

[Dockerfile](file:///c:/Users/adity/OneDrive/Desktop/ResQueNet/ResQueNet/Dockerfile) uses `node:22-bookworm-slim` (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, `--max-old-space-size=320`) so the web server runs reliably inside 512 MB cloud containers while binding automatically to `$PORT`:

- Set `SESSION_SECRET`, `AGENT_TOKEN`, `DEVICE_TOKEN_NGO1`, `SEED_*_PASSWORD`, `FORCE_HTTPS=true`, and `NEXT_PUBLIC_BASE_URL` in your cloud environment.
- Add `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` so incident data and metrics persist across free-tier sleeps and redeploys.
- Point your local Playwright worker at Render when needed:
  ```powershell
  $env:BASE_URL="https://<your-render-service>.onrender.com"
  npm run agent
  ```

---

## Developer Tooling (Commit Classifier & README Generator)

- **Husky Git Hooks (`.husky/`):** `pre-commit` and `prepare-commit-msg` analyze `git diff --cached` (excluding `.env*`, keys, and credentials) to suggest `<prefix>: <short description>` across the 9 wHACKiest prefixes (`whack`, `unbreak`, `polish`, `brainwave`, `experiment`, `blueprint`, `scribble`, `tune`, `checkpoint`), and `commit-msg` enforces the convention.
- **CLI Commands:** Run `npm run classify` or `npm run readme:generate` locally; `.github/workflows/readme-generator.yml` automates repository documentation analysis on push.

---

## Limitations

- All bundled portals (`/portals/*`) and rescue/shelter/hospital inventories are simulated.
- ML models were trained on synthetic prototype data and act strictly as human-reviewed decision support.
- Resource distances use Haversine straight-line geometry rather than flood-aware road routing.
- `api_request_metrics` retention automatically prunes samples older than 7 days (`METRICS_RETENTION_DAYS = 7`).
