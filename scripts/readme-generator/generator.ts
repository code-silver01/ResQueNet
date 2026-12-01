import { GoogleGenerativeAI } from "@google/generative-ai";
import fs from "fs";
import path from "path";
import { analyzeRepository, type RepoAnalysis } from "./analyzer";

const PRESERVE_MARK_START = "<!-- RESQNET:PRESERVE:START -->";
const PRESERVE_MARK_END = "<!-- RESQNET:PRESERVE:END -->";

const PRESERVED_SECTION_TITLES = ["Trust and safety", "Roadmap", "Contributing", "License"];

export function extractPreservedBlocks(existingReadme: string): {
  explicitBlocks: string[];
  sections: Map<string, string>;
} {
  const explicitBlocks: string[] = [];
  if (!existingReadme) return { explicitBlocks, sections: new Map() };

  const blockRe = new RegExp(`${PRESERVE_MARK_START}[\\s\\S]*?${PRESERVE_MARK_END}`, "g");
  for (const m of existingReadme.matchAll(blockRe)) {
    explicitBlocks.push(m[0].trim());
  }

  const sections = new Map<string, string>();
  const lines = existingReadme.split(/\r?\n/);
  let currentHeading: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (currentHeading && PRESERVED_SECTION_TITLES.includes(currentHeading)) {
      const content = buffer.join("\n").trim();
      if (content) sections.set(currentHeading, content);
    }
  };

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      flush();
      currentHeading = h2[1].trim();
      buffer = [];
    } else if (currentHeading) {
      buffer.push(line);
    }
  }
  flush();

  return { explicitBlocks, sections };
}

async function generateRecentActivitySummary(
  analysis: RepoAnalysis,
  options: { useLlm?: boolean; apiKey?: string }
): Promise<string> {
  if (analysis.recentCommits.length === 0) {
    return "- Repository snapshot analyzed without local Git history metadata.";
  }

  const ruleBullets = analysis.recentCommits
    .slice(0, 5)
    .map((c) => `- \`${c.hash}\` (${c.date || "recent"}): ${c.subject}`)
    .join("\n");

  const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  const canCallLlm = Boolean(options.useLlm) && apiKey.length > 10 && !apiKey.includes("your_");
  if (!canCallLlm) return ruleBullets;

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: "gemini-1.5-flash",
      generationConfig: { temperature: 0.2 },
    });
    const prompt = `Summarize the latest actual commits for RESQNET into 3-4 concise markdown bullet points. Only state facts explicitly visible in these commit subjects and module counts; do not invent capabilities.
Commits:
${analysis.recentCommits.map((c) => `${c.hash}: ${c.subject}`).join("\n")}
Routes detected: ${analysis.uiRoutes.length} UI routes, ${analysis.apiRoutes.length} API routes.
Hardware script present: ${analysis.hardware.present}.`;

    const res = await model.generateContent(prompt);
    const text = res.response.text().trim();
    if (text && text.length > 20) return text;
  } catch {
    // Graceful fallback if Gemini key/network fails
  }

  return ruleBullets;
}

export async function buildPersonalizedReadme(
  analysis: RepoAnalysis,
  existingReadmeContent = "",
  options: { useLlm?: boolean; apiKey?: string } = {}
): Promise<string> {
  const { pkg, uiRoutes, apiRoutes, libModules, dbTables, envVars, mlCapabilities, hardware } = analysis;
  const { explicitBlocks, sections } = extractPreservedBlocks(existingReadmeContent);
  const recentSummary = await generateRecentActivitySummary(analysis, options);

  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const techRows: Array<[string, string, string]> = [];
  if (deps.next) techRows.push(["Frontend Framework", `Next.js \`${deps.next}\` (React \`${deps.react || "detected"}\`, TypeScript)`, "App Router pages, SSR auth checks, live dashboards"]);
  if (deps.tailwindcss || deps["@tailwindcss/postcss"]) {
    techRows.push(["Styling & Motion", `Tailwind CSS \`${deps.tailwindcss || "v4"}\`${deps.motion ? `, Motion \`${deps.motion}\`` : ""}`, "Risograph root poster (`/`), ambient light mode + dark mode consoles"]);
  }
  if (deps["better-sqlite3"] || deps["@libsql/client"]) {
    techRows.push(["Database", "`better-sqlite3` (WAL SQLite) / `@libsql/client` (Turso)", `${dbTables.length > 0 ? `${dbTables.length} tables (${dbTables.slice(0, 6).join(", ")}...)` : "Relational incident & audit storage"}`]);
  }
  if (deps.playwright) techRows.push(["Browser Automation", `Playwright \`${deps.playwright}\``, "Visits directories, fills portal forms, captures screenshots, pauses for human Approve"]);
  if (deps["@google/generative-ai"]) techRows.push(["AI Extraction & Triage", `Google Gemini SDK \`${deps["@google/generative-ai"]}\``, "Incident schema extraction + voice distress classification (with local fallbacks)"]);
  if (deps.elevenlabs) techRows.push(["Voice Synthesis", `ElevenLabs SDK \`${deps.elevenlabs}\``, "Low-latency adaptive speech guidance (`eleven_turbo_v2_5`)"]);
  if (hardware.present) techRows.push(["Hardware Client", `Python 3 (${hardware.requirements.join(", ") || "gpiozero, requests, spidev"})`, "Raspberry Pi LED/buzzer/button client + read-only SX1278 LoRa probe"]);
  if (deps.husky) techRows.push(["Dev Productivity", `Husky \`${deps.husky}\` + \`tsx\``, "wHACKiest commit classifier hooks + automated PR-based README workflow"]);
  if (techRows.length === 0) {
    techRows.push(["Runtime", `${pkg.name} v${pkg.version}`, pkg.description || "Metadata read from workspace"]);
  }

  const lines: string[] = [];
  lines.push(`# ${pkg.name.toUpperCase()}`);
  lines.push("");
  lines.push("**From emergency reports to human-approved coordinated rescue.**");
  lines.push("");
  lines.push(
    pkg.description ||
      "RESQNET is a supervised browser-agent disaster coordination platform combining citizen incident intake, deterministic rule-based resource ranking, human-gated portal automation, multi-role NGO/District dispatch, and optional Raspberry Pi hardware alerting."
  );
  lines.push("");
  lines.push(
    "> **Safety Notice:** RESQNET does not dispatch real emergency services. Always dial **112** or your local disaster helpline first in a life-threatening emergency. Bundled directories and portals under `/portals/*` are **SIMULATED**."
  );
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push("## Overview & Problem Statement");
  lines.push("");
  lines.push(
    "During disasters, official advisories, rescue rosters, accessible shelter lists, hospital trauma statuses, and missing-person logs are fragmented across separate portals. Affected residents end up re-entering details manually, while agencies lack atomic coordination and transparent audit trails."
  );
  lines.push("");
  lines.push("RESQNET solves this by collecting one verified intake report, ranking resources mathematically (never with an LLM), pre-filling portal forms visibly via Playwright, enforcing human approval gates, and broadcasting requests across NGOs and District Authority.");
  lines.push("");

  lines.push("## Citizen, NGO & District Workflows");
  lines.push("");
  lines.push("1. **Citizen (`/report`, `/citizen`):** Reports distress via text or ElevenLabs adaptive voice intake, verifies extracted fields & Medical Relay consent, triggers NGO broadcast (`RQ-XXXX`), and tracks the live countdown + NGO/District acceptance status.");
  lines.push("2. **NGO Responder (`/ngo`, `/portals/ngo-response`):** Receives `BROADCAST` requests atomically (`NGO1`, `NGO2`, `NGO3`). First valid accept (web button or Raspberry Pi button) locks the request, queues a Playwright automation job (`PENDING` -> `RUNNING` -> `AWAITING_APPROVAL`), and submits only after supervisor **Approve**.");
  lines.push("3. **District Authority (`/district`, `/demo`):** Automatically receives requests as `ESCALATED` when `NGO_RESPONSE_TIMEOUT_SEC` expires without an NGO accept, views audit logs, acknowledges escalations, and manages demo state.");
  lines.push("");

  lines.push("## Emergency Request Lifecycle & Dispatch Logic");
  lines.push("");
  lines.push("| Phase | States | Coordination Guarantee |");
  lines.push("|---|---|---|");
  lines.push("| Intake & Matching | `Reported` -> `Matched` -> `Awaiting approval` | Deterministic hard filters (capability + wheelchair accessibility for shelters) and 100-pt score |");
  lines.push("| Multi-NGO Broadcast | `SUBMITTED` -> `BROADCAST` (`NEW` per NGO) | Authoritative `expires_at` clock; atomic conditional SQL update prevents dual NGO claims |");
  lines.push("| Resolution / Escalation | `ACCEPTED` / `ESCALATED` -> `ACKNOWLEDGED` | Timed-out requests transition atomically to District Authority and trigger hardware `AMBER` packet prep |");
  lines.push("");

  lines.push("## Tech Stack & Architecture");
  lines.push("");
  lines.push("| Layer | Technology | Role in Repository |");
  lines.push("|---|---|---|");
  for (const [layer, tech, role] of techRows) {
    lines.push(`| ${layer} | ${tech} | ${role} |`);
  }
  lines.push("");

  lines.push("## UI Routes & Backend APIs");
  lines.push("");
  lines.push(`- **UI Pages Detected (${uiRoutes.length}):** ${uiRoutes.length > 0 ? uiRoutes.map((r) => `\`${r}\``).join(", ") : "None detected"}`);
  lines.push(`- **API Endpoints Detected (${apiRoutes.length}):**`);
  if (apiRoutes.length > 0) {
    for (const api of apiRoutes) {
      lines.push(`  - \`${api}\``);
    }
  } else {
    lines.push("  - None detected in `src/app/api/`.");
  }
  if (libModules.length > 0) {
    lines.push(`- **Core Backend Modules (` + libModules.length + `):** ` + libModules.map((m) => `\`${m}\``).join(", "));
  }
  if (dbTables.length > 0) {
    lines.push(`- **Database Tables (${dbTables.length}):** ${dbTables.map((t) => `\`${t}\``).join(", ")}`);
  }
  lines.push("");

  lines.push("## Intelligence & ML Modules (Verified Repository Status)");
  lines.push("");
  lines.push("| Module / Capability | Status | Location | Implementation Notes |");
  lines.push("|---|---|---|---|");
  for (const cap of mlCapabilities) {
    lines.push(`| ${cap.name} | ${cap.present ? "Implemented" : "Not present yet"} | \`${cap.source}\` | ${cap.notes} |`);
  }
  lines.push("");

  lines.push("## Raspberry Pi Hardware & LoRa Packet Status");
  lines.push("");
  if (hardware.present) {
    lines.push(`- **Device Service:** \`${hardware.scriptPath}\` polls \`GET /api/device/state\` (Bearer token authenticated, \`POLL_INTERVAL=1\`s) and claims tickets on GPIO button press via \`POST /api/device/accept\`.`);
    if (hardware.gpioPins.length > 0) {
      lines.push(`- **GPIO Pin Mapping:** ${hardware.gpioPins.map((g) => `\`${g.label}=${g.pin}\``).join(", ")}.`);
    }
    lines.push(`- **LoRa / SX1278 Hardware Status:** ${hardware.rfTransmissionDisabled ? "Read-only SPI0 standby probe (`RegVersion 0x42`, SLEEP `0x80` / STANDBY `0x81`, **RF TRANSMISSION DISABLED**)." : "SPI hardware probe configured."}`);
    if (hardware.packetKeys.length > 0) {
      lines.push(`- **Escalation Packet Format:** Deterministic 7-field compact UTF-8 JSON (\`${hardware.packetKeys.join(", ")}\`) checksummed with \`${hardware.crcAlgorithm}\` printed locally on escalation without transmitting RF.`);
    }
  } else {
    lines.push("- No `pi-device/` hardware client detected in this workspace snapshot.");
  }
  lines.push("");

  lines.push("## Installation, Configuration & Commands");
  lines.push("");
  lines.push("```bash");
  lines.push("npm install");
  if (pkg.scripts.seed) lines.push("npm run seed");
  if (pkg.scripts.dev) lines.push("npm run dev");
  lines.push("```");
  lines.push("");
  lines.push("### Available Scripts");
  lines.push("");
  const scriptEntries = Object.entries(pkg.scripts);
  if (scriptEntries.length > 0) {
    lines.push("| Command | Script |");
    lines.push("|---|---|");
    for (const [name, cmd] of scriptEntries) {
      lines.push(`| \`npm run ${name}\` | \`${cmd}\` |`);
    }
  } else {
    lines.push("- No npm scripts defined in `package.json`.");
  }
  lines.push("");

  lines.push("### Environment Variables (Names Only — Never Commit Secrets)");
  lines.push("");
  if (envVars.length > 0) {
    lines.push("| Variable | Purpose |");
    lines.push("|---|---|");
    for (const v of envVars) {
      lines.push(`| \`${v.name}\` | ${v.description} |`);
    }
  } else {
    lines.push("- Configure environment variables in `.env.local` (no `.env.local.example` found in snapshot).");
  }
  lines.push("");

  lines.push("## Repository Structure & Demo Notes");
  lines.push("");
  lines.push(`- **Top-Level Entries:** ${analysis.topLevelStructure.map((t) => `\`${t}\``).join(", ") || "Unavailable"}`);
  lines.push(`- **Captured Agent Screenshots (` + "`public/screenshots/`" + `):** ${analysis.screenshotCount} file(s) currently present locally (excluded from git by \`.gitignore\` except \`.gitkeep\`).`);
  lines.push(
    `- **Developer Productivity Integration:** ${analysis.hasHuskyHooks ? "Husky hooks active in `.husky/` (`npm run classify`)" : "Commit classifier scripts under `scripts/commit-classifier/`"}; ${analysis.hasGithubWorkflow ? "GitHub Actions README PR workflow at `.github/workflows/readme-generator.yml`" : "README generator under `scripts/readme-generator/`"}.`
  );
  lines.push("");

  lines.push("## Recent Activity");
  lines.push("");
  lines.push(recentSummary);
  lines.push("");

  // Preserve custom user-written sections from existing README instead of overwriting them blindly
  for (const title of PRESERVED_SECTION_TITLES) {
    const body = sections.get(title);
    if (body) {
      lines.push(`## ${title}`);
      lines.push("");
      lines.push(body);
      lines.push("");
    }
  }

  for (const block of explicitBlocks) {
    lines.push(block);
    lines.push("");
  }

  lines.push(`<!-- Generated cleanly from workspace facts on ${analysis.generatedDate} by scripts/readme-generator -->`);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

export async function generateReadmeFile(options: {
  rootDir?: string;
  outputPath?: string;
  dryRun?: boolean;
  check?: boolean;
  useLlm?: boolean;
}): Promise<{ changed: boolean; content: string; outputPath: string }> {
  const rootDir = options.rootDir || process.cwd();
  const outputPath = path.resolve(rootDir, options.outputPath || "README.md");
  const existing = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, "utf-8") : "";
  const analysis = analyzeRepository(rootDir);
  const content = await buildPersonalizedReadme(analysis, existing, { useLlm: options.useLlm });
  const changed = existing.replace(/\r\n/g, "\n") !== content.replace(/\r\n/g, "\n");

  if (!options.dryRun && !options.check && changed) {
    fs.writeFileSync(outputPath, content, "utf-8");
  }

  return { changed, content, outputPath };
}
