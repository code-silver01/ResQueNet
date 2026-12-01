import { execSync } from "child_process";
import fs from "fs";
import path from "path";

export interface PackageMetadata {
  name: string;
  version: string;
  description: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

export interface MlModuleStatus {
  name: string;
  present: boolean;
  source: string;
  notes: string;
}

export interface HardwareFacts {
  present: boolean;
  scriptPath: string;
  gpioPins: Array<{ label: string; pin: string }>;
  packetKeys: string[];
  crcAlgorithm: string;
  rfTransmissionDisabled: boolean;
  requirements: string[];
}

export interface RepoAnalysis {
  rootDir: string;
  generatedDate: string;
  pkg: PackageMetadata;
  uiRoutes: string[];
  apiRoutes: string[];
  libModules: string[];
  dbTables: string[];
  envVars: Array<{ name: string; description: string }>;
  mlCapabilities: MlModuleStatus[];
  hardware: HardwareFacts;
  recentCommits: Array<{ hash: string; subject: string; date: string }>;
  screenshotCount: number;
  hasHuskyHooks: boolean;
  hasGithubWorkflow: boolean;
  topLevelStructure: string[];
}

function walkFiles(dir: string, rootDir: string, maxDepth = 5, depth = 0): string[] {
  if (!fs.existsSync(dir) || depth > maxDepth) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", ".git", "__pycache__", ".venv"].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, rootDir, maxDepth, depth + 1));
    } else {
      results.push(path.relative(rootDir, full).replace(/\\/g, "/"));
    }
  }
  return results;
}

function readPackageMetadata(rootDir: string): PackageMetadata {
  const pkgPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return {
      name: path.basename(rootDir) || "resqnet",
      version: "0.0.0",
      description: "",
      scripts: {},
      dependencies: {},
      devDependencies: {},
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as Partial<PackageMetadata>;
    return {
      name: raw.name || path.basename(rootDir) || "resqnet",
      version: raw.version || "0.0.0",
      description: raw.description || "",
      scripts: raw.scripts && typeof raw.scripts === "object" ? raw.scripts : {},
      dependencies: raw.dependencies && typeof raw.dependencies === "object" ? raw.dependencies : {},
      devDependencies: raw.devDependencies && typeof raw.devDependencies === "object" ? raw.devDependencies : {},
    };
  } catch {
    return {
      name: path.basename(rootDir) || "resqnet",
      version: "0.0.0",
      description: "",
      scripts: {},
      dependencies: {},
      devDependencies: {},
    };
  }
}

function parseEnvTemplate(rootDir: string): Array<{ name: string; description: string }> {
  // Intentionally read ONLY `.example` / `.sample` templates, never `.env` or `.env.local` secret files.
  const candidates = [".env.local.example", ".env.example"];
  const found = candidates.map((c) => path.join(rootDir, c)).find((p) => fs.existsSync(p));
  if (!found) return [];

  const vars: Array<{ name: string; description: string }> = [];
  let pendingComment = "";
  for (const rawLine of fs.readFileSync(found, "utf-8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      pendingComment = "";
      continue;
    }
    if (line.startsWith("#")) {
      const cleaned = line.replace(/^#\s*/, "");
      if (cleaned.includes("=") && /^[A-Z0-9_]+\s*=/.test(cleaned)) {
        const name = cleaned.split("=")[0].trim();
        vars.push({ name, description: pendingComment || "Optional configuration variable" });
      } else {
        pendingComment = cleaned;
      }
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx > 0) {
      const name = line.slice(0, eqIdx).trim();
      if (/^[A-Z0-9_]+$/.test(name)) {
        vars.push({ name, description: pendingComment || "Environment configuration value" });
      }
      pendingComment = "";
    }
  }
  return vars;
}

function parseDbTables(rootDir: string): string[] {
  const schemaPath = path.join(rootDir, "src", "lib", "db", "schema.sql");
  if (!fs.existsSync(schemaPath)) return [];
  const sql = fs.readFileSync(schemaPath, "utf-8");
  const tables: string[] = [];
  const regex = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sql)) !== null) {
    tables.push(match[1]);
  }
  return tables;
}

function inspectHardware(rootDir: string): HardwareFacts {
  const pyPath = path.join(rootDir, "pi-device", "resqnet_box.py");
  const reqPath = path.join(rootDir, "pi-device", "requirements.txt");
  if (!fs.existsSync(pyPath)) {
    return {
      present: false,
      scriptPath: "",
      gpioPins: [],
      packetKeys: [],
      crcAlgorithm: "",
      rfTransmissionDisabled: true,
      requirements: [],
    };
  }

  const pySrc = fs.readFileSync(pyPath, "utf-8");
  const gpioPins: Array<{ label: string; pin: string }> = [];
  const pinMatches = pySrc.matchAll(/^(PIN_[A-Z0-9_]+)\s*=\s*(\d+)/gm);
  for (const m of pinMatches) {
    gpioPins.push({ label: m[1], pin: `BCM ${m[2]}` });
  }

  const packetKeys: string[] = [];
  const keysBlock = pySrc.match(/PACKET_KEYS\s*=\s*\(([\s\S]*?)\)/);
  if (keysBlock) {
    for (const k of keysBlock[1].matchAll(/"([a-z0-9_]+)"/g)) {
      packetKeys.push(k[1]);
    }
  }

  const crcMatch = pySrc.match(/CRC-16\/CCITT-FALSE[^"\n]*/i);
  const crcAlgorithm = crcMatch ? crcMatch[0] : "CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF)";
  const rfTransmissionDisabled = /NO RF TX|RF TRANSMISSION DISABLED/i.test(pySrc);
  const requirements = fs.existsSync(reqPath)
    ? fs
        .readFileSync(reqPath, "utf-8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  return {
    present: true,
    scriptPath: "pi-device/resqnet_box.py",
    gpioPins,
    packetKeys,
    crcAlgorithm,
    rfTransmissionDisabled,
    requirements,
  };
}

function inspectMlCapabilities(rootDir: string, allFiles: string[]): MlModuleStatus[] {
  const capabilities: MlModuleStatus[] = [];

  const hasGemini = allFiles.includes("src/lib/gemini.ts");
  capabilities.push({
    name: "LLM Incident Extraction",
    present: hasGemini,
    source: hasGemini ? "src/lib/gemini.ts" : "not present",
    notes: hasGemini
      ? "Uses Gemini (`gemini-1.5-flash`, JSON output) to extract incident fields with deterministic `heuristicExtract()` fallback."
      : "Not detected in repository.",
  });

  const hasVoiceTriage = allFiles.includes("src/app/api/voice/triage-and-speak/route.ts");
  capabilities.push({
    name: "Adaptive Voice Distress Triage & TTS",
    present: hasVoiceTriage,
    source: hasVoiceTriage ? "src/app/api/voice/triage-and-speak/route.ts" : "not present",
    notes: hasVoiceTriage
      ? "Classifies distress state (`SEVERE_PANIC`, `PANTING_SHOCK`, `CRITICAL_INJURY`, `DISTRESSED_CALM`), sets `voice_stability` (0.85–0.90), and synthesizes guidance via ElevenLabs (`eleven_turbo_v2_5`) with browser Web Speech fallback."
      : "Not detected in repository.",
  });

  const hasPriorityScorer = allFiles.includes("src/lib/priority.ts") && allFiles.includes("src/lib/scorer.ts");
  capabilities.push({
    name: "Deterministic Priority & Resource Matching",
    present: hasPriorityScorer,
    source: hasPriorityScorer ? "src/lib/priority.ts, src/lib/scorer.ts" : "not present",
    notes: hasPriorityScorer
      ? "Rule-based additive priority scoring and 100-point Haversine/accessibility resource ranking (LLM never ranks)."
      : "Not detected in repository.",
  });

  const dupFile = allFiles.find((f) => /duplicate.*(model|detect|incident|emergency)|src\/lib\/ml\/.*duplicate/i.test(f));
  capabilities.push({
    name: "Duplicate Emergency Detection ML Model",
    present: Boolean(dupFile),
    source: dupFile || "not present in repository",
    notes: dupFile
      ? `Implemented in \`${dupFile}\`.`
      : "Not present in repository yet (fuzzy person matching exists in `src/lib/fuzzyMatch.ts` for MissingLink only).",
  });

  const severityFile = allFiles.find((f) => /severity.*(model|predict)|src\/lib\/ml\/.*severity/i.test(f));
  capabilities.push({
    name: "Severity Prediction ML Model",
    present: Boolean(severityFile),
    source: severityFile || "not present in repository",
    notes: severityFile
      ? `Implemented in \`${severityFile}\`.`
      : "Not present in repository yet (rule-based priority points live in `src/lib/priority.ts`).",
  });

  const anomalyFile = allFiles.find((f) => /anomaly.*(model|detect)|src\/lib\/ml\/.*anomaly/i.test(f));
  capabilities.push({
    name: "Anomaly Detection ML Model",
    present: Boolean(anomalyFile),
    source: anomalyFile || "not present in repository",
    notes: anomalyFile
      ? `Implemented in \`${anomalyFile}\`.`
      : "Not present in repository yet.",
  });

  return capabilities;
}

function readRecentCommits(rootDir: string): Array<{ hash: string; subject: string; date: string }> {
  try {
    const raw = execSync('git log -n 8 --pretty=format:"%h|%s|%cs"', {
      cwd: rootDir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^"|"$/g, "").trim())
      .filter(Boolean)
      .map((line) => {
        const [hash, subject, date] = line.split("|");
        return { hash: hash || "", subject: subject || "", date: date || "" };
      })
      .filter((c) => c.hash && c.subject);
  } catch {
    return [];
  }
}

export function analyzeRepository(rootDir = process.cwd()): RepoAnalysis {
  const pkg = readPackageMetadata(rootDir);
  const allFiles = walkFiles(rootDir, rootDir, 6);

  const uiRoutes = allFiles
    .filter((f) => /^src\/app\/.*page\.tsx$/.test(f) && !f.includes("/api/"))
    .map((f) => {
      const stripped = f.replace(/^src\/app/, "").replace(/\/page\.tsx$/, "");
      return stripped || "/";
    })
    .sort();

  const apiRoutes = allFiles
    .filter((f) => /^src\/app\/api\/.*route\.ts$/.test(f))
    .map((f) => f.replace(/^src\/app/, "").replace(/\/route\.ts$/, ""))
    .sort();

  const libModules = allFiles
    .filter((f) => /^src\/lib\/.*\.(ts|sql)$/.test(f))
    .sort();

  const screenshotDir = path.join(rootDir, "public", "screenshots");
  const screenshotCount = fs.existsSync(screenshotDir)
    ? fs.readdirSync(screenshotDir).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).length
    : 0;

  const topLevelStructure = fs.existsSync(rootDir)
    ? fs
        .readdirSync(rootDir, { withFileTypes: true })
        .filter((e) => !["node_modules", ".next", ".git"].includes(e.name))
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
        .sort()
    : [];

  return {
    rootDir,
    generatedDate: new Date().toISOString().slice(0, 10),
    pkg,
    uiRoutes,
    apiRoutes,
    libModules,
    dbTables: parseDbTables(rootDir),
    envVars: parseEnvTemplate(rootDir),
    mlCapabilities: inspectMlCapabilities(rootDir, allFiles),
    hardware: inspectHardware(rootDir),
    recentCommits: readRecentCommits(rootDir),
    screenshotCount,
    hasHuskyHooks: fs.existsSync(path.join(rootDir, ".husky", "commit-msg")),
    hasGithubWorkflow: fs.existsSync(path.join(rootDir, ".github", "workflows", "readme-generator.yml")),
    topLevelStructure,
  };
}
