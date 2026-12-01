import { GoogleGenerativeAI } from "@google/generative-ai";
import { filterSensitiveSnapshot } from "./security";
import {
  ClassificationAlternative,
  ClassificationResult,
  COMMIT_PREFIXES,
  CommitPrefix,
  ConfidenceLevel,
  DiffSnapshot,
  StagedFileStat,
  ValidationResult,
} from "./types";

interface ScoreBucket {
  score: number;
  reasons: string[];
}

function emptyScoreMap(): Record<CommitPrefix, ScoreBucket> {
  return {
    whack: { score: 0, reasons: [] },
    unbreak: { score: 0, reasons: [] },
    polish: { score: 0, reasons: [] },
    brainwave: { score: 0, reasons: [] },
    experiment: { score: 0, reasons: [] },
    blueprint: { score: 0, reasons: [] },
    scribble: { score: 0, reasons: [] },
    tune: { score: 0, reasons: [] },
    checkpoint: { score: 0, reasons: [] },
  };
}

function addScore(
  buckets: Record<CommitPrefix, ScoreBucket>,
  prefix: CommitPrefix,
  points: number,
  reason: string
) {
  buckets[prefix].score += points;
  if (!buckets[prefix].reasons.includes(reason)) {
    buckets[prefix].reasons.push(reason);
  }
}

export function detectResqnetSubsystems(files: StagedFileStat[]): string[] {
  const subs = new Set<string>();
  for (const f of files) {
    const p = f.path.replace(/\\/g, "/").toLowerCase();
    if (/pi-device\/|api\/device\/|lora|sx1278|crc16/.test(p)) subs.add("Raspberry Pi & LoRa Hardware");
    if (/gemini|voice\/triage|elevenlabs|ml\/|models\/|duplicate|severity|anomaly/.test(p)) {
      subs.add("AI/ML & Voice Triage");
    }
    if (/coordination|scorer|priority|api\/ngo|api\/district|api\/citizen|api\/intake/.test(p)) {
      subs.add("Emergency Dispatch & Scoring");
    }
    if (/src\/lib\/agent|agent-worker|src\/app\/agent|src\/app\/portals/.test(p)) {
      subs.add("Playwright Agent & Portals");
    }
    if (/src\/components|globals\.css|src\/app\/.*page\.tsx|client\.tsx/.test(p)) {
      subs.add("Next.js Web UI");
    }
    if (/src\/lib\/db|src\/lib\/auth|schema\.sql/.test(p)) subs.add("Database & Auth");
    if (/test|spec|__tests__|acceptance-tests|challenge1-tests/.test(p)) subs.add("Test Suite");
    if (/\.md$|^docs\/|\.github\/workflows|\.env.*\.example$/.test(p)) subs.add("Docs & Automation");
    if (/scripts\/(commit-classifier|readme-generator)|\.husky\//.test(p)) subs.add("Dev Productivity Hooks");
  }
  return Array.from(subs);
}

function extractAddedLines(diffText: string): string {
  return diffText
    .split(/\r?\n/)
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");
}

function extractRemovedLines(diffText: string): string {
  return diffText
    .split(/\r?\n/)
    .filter((line) => line.startsWith("-") && !line.startsWith("---"))
    .map((line) => line.slice(1))
    .join("\n");
}

function buildDescription(
  prefix: CommitPrefix,
  files: StagedFileStat[],
  subsystems: string[],
  addedText: string
): string {
  const paths = files.map((f) => f.path.replace(/\\/g, "/"));
  const lowerAdded = addedText.toLowerCase();
  const primaryBasename = paths[0]?.split("/").pop()?.replace(/\.[^.]+$/, "") || "changes";

  switch (prefix) {
    case "brainwave": {
      if (/duplicate/i.test(paths.join(" ") + " " + lowerAdded)) {
        return "add duplicate emergency detection model";
      }
      if (/severity/i.test(paths.join(" ") + " " + lowerAdded)) {
        return "add emergency severity prediction model";
      }
      if (/anomaly/i.test(paths.join(" ") + " " + lowerAdded)) {
        return "add incident anomaly detection pipeline";
      }
      if (paths.some((p) => /voice|triage|elevenlabs/i.test(p))) {
        return "enhance adaptive voice distress triage";
      }
      return "update AI/ML triage and inference logic";
    }
    case "unbreak": {
      if (paths.some((p) => /coordination|ngo|accept/i.test(p)) || /concurrent|multiple ngo|atomic|already accepted/i.test(lowerAdded)) {
        return "prevent duplicate NGO acceptance race condition";
      }
      if (paths.some((p) => /pi-device|device/i.test(p))) {
        return "fix Raspberry Pi hardware polling error handling";
      }
      if (paths.some((p) => /agent|loop/i.test(p))) {
        return "resolve Playwright agent execution edge case";
      }
      return `fix bug in ${primaryBasename}`;
    }
    case "polish": {
      if (paths.some((p) => /ngo/i.test(p))) return "improve NGO incident dashboard UI";
      if (paths.some((p) => /citizen/i.test(p))) return "refine citizen incident tracker UI";
      if (paths.some((p) => /landing/i.test(p))) return "polish risograph landing page layout";
      return "improve UI styling and user experience";
    }
    case "whack": {
      if (/offline/i.test(paths.join(" ") + " " + lowerAdded)) {
        return "introduce offline emergency reporting workflow";
      }
      if (subsystems.includes("Dev Productivity Hooks")) {
        return "add commit classifier and automated README generator";
      }
      if (paths.some((p) => /src\/app\/api\//i.test(p))) {
        return `add ${primaryBasename} emergency API endpoint`;
      }
      return `add ${primaryBasename} feature capability`;
    }
    case "tune": {
      if (paths.some((p) => /pi-device|device/i.test(p)) && /poll|interval|sleep|timeout/i.test(lowerAdded)) {
        return "optimize Raspberry Pi polling interval";
      }
      if (/index|pragma|wal|cache|memo|latency/i.test(lowerAdded)) {
        return "optimize query and runtime performance";
      }
      return `tune ${primaryBasename} execution speed`;
    }
    case "blueprint": {
      if (paths.some((p) => /coordination|dispatch/i.test(p))) {
        return "restructure emergency dispatch pipeline";
      }
      if (paths.some((p) => /db\/|schema/i.test(p))) {
        return "refactor database schema and adapter layer";
      }
      return `refactor ${primaryBasename} module architecture`;
    }
    case "checkpoint": {
      if (paths.some((p) => /acceptance|ngo|emergency/i.test(p))) {
        return "add emergency coordination validation tests";
      }
      return `add verification tests for ${primaryBasename}`;
    }
    case "scribble": {
      if (paths.some((p) => /pi-device\/README/i.test(p))) {
        return "document Raspberry Pi wiring and setup";
      }
      if (paths.some((p) => /README\.md$/i.test(p))) {
        return "update RESQNET project documentation";
      }
      return `document ${primaryBasename} configuration`;
    }
    case "experiment": {
      return `prototype experimental ${primaryBasename} workflow`;
    }
  }
}

export function classifyDiffRules(snapshot: DiffSnapshot): ClassificationResult {
  const { safeFiles, excludedSensitiveFiles, safeDiffText } = filterSensitiveSnapshot(snapshot);

  if (snapshot.files.length === 0 && !snapshot.diffText.trim()) {
    return {
      status: "empty",
      prefix: null,
      description: "",
      suggestedMessage: null,
      confidence: 0,
      confidenceLevel: "low",
      isMixedChanges: false,
      subsystems: [],
      reasons: ["No staged changes detected (`git diff --cached` is empty)."],
      alternatives: [],
      excludedSensitiveFiles,
      analyzedFiles: [],
      source: "rules",
    };
  }

  if (safeFiles.length === 0 && excludedSensitiveFiles.length > 0) {
    return {
      status: "only_sensitive",
      prefix: null,
      description: "",
      suggestedMessage: null,
      confidence: 0,
      confidenceLevel: "low",
      isMixedChanges: false,
      subsystems: [],
      reasons: [
        "All staged files matched sensitive file exclusions (.env, keys, credentials, or local DB artifacts) and were skipped.",
      ],
      alternatives: [],
      excludedSensitiveFiles,
      analyzedFiles: [],
      source: "rules",
    };
  }

  const buckets = emptyScoreMap();
  const subsystems = detectResqnetSubsystems(safeFiles);
  const addedText = extractAddedLines(safeDiffText);
  const removedText = extractRemovedLines(safeDiffText);
  const combinedAddedAndPaths = `${safeFiles.map((f) => f.path).join("\n")}\n${addedText}`.toLowerCase();

  let hasCodeFile = false;
  let hasDocFile = false;
  let hasUiFile = false;
  let hasTestFile = false;
  let hasMlFile = false;
  let hasExperimentFile = false;

  for (const file of safeFiles) {
    const p = file.path.replace(/\\/g, "/");
    const lower = p.toLowerCase();
    const isAddedFile = file.status === "A";

    // File-path & extension signals
    if (/(^|\/)(test|tests|spec|__tests__)\/|(\.|_)(test|spec)\.[cm]?[jt]sx?$|acceptance-tests\.ts$|challenge1-tests\.ts$/i.test(lower)) {
      hasTestFile = true;
      addScore(buckets, "checkpoint", 6, `Test or validation file touched (${p})`);
      continue;
    }

    if (/\.(md|mdx|txt|rst)$|\.env(\.[a-z0-9_-]+)?\.(example|sample|template)$/i.test(lower)) {
      hasDocFile = true;
      addScore(buckets, "scribble", 5, `Documentation file modified (${p})`);
      continue;
    }

    if (/(^|\/)(experiment|experiments|prototype|prototypes|poc|scratch)\//i.test(lower)) {
      hasExperimentFile = true;
      addScore(buckets, "experiment", 6, `Experimental/prototype directory path (${p})`);
    }

    if (/src\/lib\/(ml|ai)\/|models\/|duplicate|severity|anomaly|gemini\.ts|voice\/triage-and-speak|\.(ipynb|onnx|pt|pkl|joblib)$/i.test(lower)) {
      hasMlFile = true;
      hasCodeFile = true;
      addScore(buckets, "brainwave", 5.5, `AI/ML intelligence file (${p})`);
    }

    if (/\.css$|\.scss$|src\/components\/landing\/|globals\.css|theme|safetybanner|navbar/i.test(lower)) {
      hasUiFile = true;
      addScore(buckets, "polish", 4.5, `UI styling or component file (${p})`);
    } else if (/client\.tsx$|page\.tsx$|src\/components\//i.test(lower)) {
      hasUiFile = true;
      if (isAddedFile) {
        addScore(buckets, "whack", 4.5, `New UI page/component introduced (${p})`);
      } else {
        addScore(buckets, "polish", 3.5, `UI screen/component updated (${p})`);
      }
    }

    if (/src\/app\/api\//i.test(lower) || /src\/lib\//i.test(lower) || /pi-device\//i.test(lower) || /scripts\//i.test(lower)) {
      hasCodeFile = true;
      if (isAddedFile) {
        addScore(buckets, "whack", 5, `New module or endpoint added (${p})`);
      }
    }

    if (/src\/lib\/db\/schema\.sql|src\/lib\/db\/index\.ts|tsconfig\.json|\.github\/workflows\//i.test(lower)) {
      addScore(buckets, "blueprint", 3.5, `Infrastructure or architecture file (${p})`);
    }
  }

  // Intent analysis on added vs removed hunks (RESQNET domain-aware)
  if (/\b(experiment|experimental|prototype|proof[- ]of[- ]concept|poc|spike|sandbox)\b/i.test(combinedAddedAndPaths)) {
    addScore(buckets, "experiment", hasExperimentFile ? 3 : 4.5, "Experimental/prototype intent in diff");
  }

  if (/\b(duplicate\s+emergency|similarity|cosine|tfidf|kmeans|classifier|predict|severity\s+model|anomaly\s+detect|neural|embedding|inference|train(ing)?|feature\s+vector)\b/i.test(combinedAddedAndPaths)) {
    addScore(buckets, "brainwave", hasMlFile ? 3.5 : 5, "ML/AI model or inference logic detected");
  }

  if (/\b(fix(es|ed)?|bug|race\s+condition|prevent\s+.*duplicate|atomic\s+lock|where\s+status\s*=|catch\s*\(|fallback|missing\s+validation|null\s+check|error\s+handling|502|retry|guard|stale)\b/i.test(addedText)) {
    addScore(buckets, "unbreak", 5, "Bug-fix or concurrency/error-handling guard added");
  }

  if (/\b(assert\.|assertEqual|describe\(|it\(|test\(|expect\(|--test-hardware|--probe-radio)\b/i.test(addedText)) {
    addScore(buckets, "checkpoint", hasTestFile ? 3 : 4.5, "Validation assertions or test runner logic added");
  }

  if (/\b(poll_interval|interval|debounce|throttle|usememo|usecallback|cache|create\s+index|pragma\s+journal_mode|max_speed_hz|latency|optimiz|fast|throughput|batch)\b/i.test(addedText)) {
    addScore(buckets, "tune", 4.5, "Performance, caching, indexing, or polling optimization detected");
  }

  if (/\b(refactor|restructure|decouple|adapter|interface\s+|abstract|extract(ed)?\s+helper|pipeline|migration|rename)\b/i.test(addedText)) {
    addScore(buckets, "blueprint", 4.5, "Architectural refactoring or adapter abstraction detected");
  } else if (safeFiles.length > 0 && hasCodeFile) {
    const totalAdds = safeFiles.reduce((s, f) => s + f.additions, 0);
    const totalDels = safeFiles.reduce((s, f) => s + f.deletions, 0);
    // Balanced multi-file rewrite across >=2 code files signals restructuring
    if (safeFiles.length >= 2 && totalAdds >= 15 && totalDels >= 12 && totalDels / Math.max(1, totalAdds) >= 0.45) {
      addScore(buckets, "blueprint", 3.5, "Balanced multi-file code restructuring");
    }
  }

  if (/\b(className=|transition-|backdrop-blur|bg-\[|text-\[|aria-label|animate-|hover:|dark:)/i.test(addedText) && !/\b(SELECT|INSERT|UPDATE|BEGIN IMMEDIATE)\b/.test(addedText)) {
    addScore(buckets, "polish", hasUiFile ? 3 : 3.5, "Visual layout, CSS, or accessibility polish in diff");
  }

  if (/\b(export\s+async\s+function\s+(POST|GET|PUT|PATCH)|export\s+default\s+function|offline\s+mode|offline\s+reporting|new\s+feature|support\s+for)\b/i.test(addedText)) {
    addScore(buckets, "whack", 4, "New handler, endpoint, or capability implemented");
  }

  // Docs-only comment changes without docs extension
  if (!hasDocFile && !hasTestFile && safeDiffText.trim()) {
    const codeMeaningfulAdded = addedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("//") && !l.startsWith("/*") && !l.startsWith("*") && !l.startsWith("#"));
    const commentAdded = addedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith("//") || l.startsWith("/*") || l.startsWith("*") || l.startsWith("#"));
    if (codeMeaningfulAdded.length === 0 && commentAdded.length > 0) {
      addScore(buckets, "scribble", 6, "Only documentation/comments modified");
    }
  }

  // If added lines exist in non-doc, non-test source files without a strong specific trigger, lean lightly toward feature vs small patch
  if (!hasDocFile && !hasTestFile && !hasUiFile && addedText.trim()) {
    const netAdd = safeFiles.reduce((s, f) => s + (f.additions - f.deletions), 0);
    if (netAdd > 20) addScore(buckets, "whack", 2, "Net new functionality added");
  }

  // Also avoid classifying pure UI work as feature unless explicitly new page/endpoint
  if (hasUiFile && !hasCodeFile && !addedText.includes("fetch(")) {
    addScore(buckets, "polish", 1.5, "UI-only surface adjustment");
  }

  // Sort scored categories
  const ranked = (Object.entries(buckets) as Array<[CommitPrefix, ScoreBucket]>)
    .map(([prefix, data]) => ({ prefix, ...data }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) {
    // Truly ambiguous diff (e.g., whitespace/tiny unknown file)
    return {
      status: "ok",
      prefix: "whack",
      description: buildDescription("whack", safeFiles, subsystems, addedText),
      suggestedMessage: `whack: ${buildDescription("whack", safeFiles, subsystems, addedText)}`,
      confidence: 0.25,
      confidenceLevel: "low",
      isMixedChanges: false,
      subsystems,
      reasons: ["Minimal or ambiguous diff; no strong intent keywords or known RESQNET file patterns matched."],
      alternatives: [
        { prefix: "unbreak", score: 0, suggestedMessage: "unbreak: fix minor issue", reasons: ["Choose if fixing a bug"] },
        { prefix: "blueprint", score: 0, suggestedMessage: "blueprint: clean up code structure", reasons: ["Choose if refactoring"] },
      ],
      excludedSensitiveFiles,
      analyzedFiles: safeFiles.map((f) => f.path),
      source: "rules",
    };
  }

  const top = ranked[0];
  const second = ranked[1];
  const totalScore = ranked.reduce((acc, r) => acc + r.score, 0);
  const share = top.score / Math.max(1, totalScore);
  const margin = second ? (top.score - second.score) / Math.max(1, top.score) : 1;

  // Detect mixed unrelated layers (e.g. docs + code + UI) or tight runner-up race
  const activeDistinctCategories = ranked.filter((r) => r.score >= 3.5);
  const isMixedChanges =
    activeDistinctCategories.length >= 2 && (second ? second.score >= top.score * 0.65 : false);

  let rawConfidence = Math.min(0.96, 0.35 + share * 0.4 + Math.min(top.score, 9) * 0.03);
  if (isMixedChanges) rawConfidence = Math.min(rawConfidence, 0.62);
  if (top.score < 3.5 || margin < 0.16) rawConfidence = Math.min(rawConfidence, 0.45);
  const confidence = Number(rawConfidence.toFixed(2));

  const confidenceLevel: ConfidenceLevel =
    confidence >= 0.72 && !isMixedChanges ? "high" : confidence >= 0.5 ? "medium" : "low";

  const description = buildDescription(top.prefix, safeFiles, subsystems, addedText);
  const alternatives: ClassificationAlternative[] = ranked.slice(1, 4).map((alt) => {
    const desc = buildDescription(alt.prefix, safeFiles, subsystems, addedText);
    return {
      prefix: alt.prefix,
      score: alt.score,
      suggestedMessage: `${alt.prefix}: ${desc}`,
      reasons: alt.reasons,
    };
  });

  // Notice: suppress removed lines lint warning cleanly
  void removedText;

  return {
    status: "ok",
    prefix: top.prefix,
    description,
    suggestedMessage: `${top.prefix}: ${description}`,
    confidence,
    confidenceLevel,
    isMixedChanges,
    subsystems,
    reasons: top.reasons,
    alternatives,
    excludedSensitiveFiles,
    analyzedFiles: safeFiles.map((f) => f.path),
    source: "rules",
  };
}

/**
 * Optional Gemini classifier layer. Never receives excluded sensitive files or unredacted secrets,
 * and always falls back to `classifyDiffRules` cleanly if key missing, offline, or invalid output.
 */
export async function classifyDiffWithOptionalLlm(
  snapshot: DiffSnapshot,
  options: { useLlm?: boolean; apiKey?: string } = {}
): Promise<ClassificationResult> {
  const baseline = classifyDiffRules(snapshot);
  if (baseline.status !== "ok") return baseline;

  const apiKey = (options.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
  const shouldCallLlm = Boolean(options.useLlm) && apiKey.length > 10 && !apiKey.includes("your_");
  if (!shouldCallLlm) return baseline;

  try {
    const { safeFiles, safeDiffText } = filterSensitiveSnapshot(snapshot);
    const truncatedDiff = safeDiffText.slice(0, 6000);
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
      model: "gemini-1.5-flash",
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
      },
    });

    const prompt = `You are a commit classifier for RESQNET (Next.js emergency response app + Playwright agent + SQLite/Turso + Raspberry Pi GPIO box + LoRa standby packets + ElevenLabs voice triage).
Allowed prefixes ONLY: ${COMMIT_PREFIXES.join(", ")}.
Changed safe files: ${safeFiles.map((f) => `${f.status}:${f.path}`).join(", ")}
RESQNET subsystems: ${baseline.subsystems.join(", ") || "General"}
Rule-based initial guess: ${baseline.suggestedMessage} (confidence ${baseline.confidence})

Sanitized staged diff (secrets redacted):
${truncatedDiff}

Respond with JSON:
{
  "prefix": one of [${COMMIT_PREFIXES.map((p) => `"${p}"`).join(", ")}],
  "description": "concise lowercase imperative description under 65 chars",
  "confidence": number between 0 and 1,
  "reason": "short 1-sentence reason"
}`;

    const res = await model.generateContent(prompt);
    const parsed = JSON.parse(res.response.text()) as {
      prefix?: string;
      description?: string;
      confidence?: number;
      reason?: string;
    };

    const candidatePrefix = String(parsed.prefix || "").trim() as CommitPrefix;
    const candidateDesc = String(parsed.description || "")
      .replace(/^[^:]+:\s*/, "")
      .trim()
      .slice(0, 72);

    if (COMMIT_PREFIXES.includes(candidatePrefix) && candidateDesc.length >= 3) {
      const llmConf =
        typeof parsed.confidence === "number" && parsed.confidence >= 0 && parsed.confidence <= 1
          ? Number(parsed.confidence.toFixed(2))
          : baseline.confidence;
      const confidenceLevel: ConfidenceLevel =
        llmConf >= 0.72 && !baseline.isMixedChanges ? "high" : llmConf >= 0.5 ? "medium" : "low";
      return {
        ...baseline,
        prefix: candidatePrefix,
        description: candidateDesc,
        suggestedMessage: `${candidatePrefix}: ${candidateDesc}`,
        confidence: llmConf,
        confidenceLevel,
        reasons: parsed.reason ? [parsed.reason, ...baseline.reasons] : baseline.reasons,
        source: "gemini+rules",
      };
    }
  } catch {
    // Graceful silent fallback to rules-based classifier
  }

  return baseline;
}

const COMMIT_MSG_REGEX = new RegExp(`^(${COMMIT_PREFIXES.join("|")}):\\s+(.+)$`);

export function validateCommitMessage(rawContent: string): ValidationResult {
  const nonCommentLines = rawContent
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0 && !line.trimStart().startsWith("#"));

  const subject = nonCommentLines[0]?.trim() || "";
  if (!subject) {
    return {
      valid: false,
      subject: "",
      reason: "Commit message is empty. Expected `<prefix>: <short description>`.",
    };
  }

  // Allow Git-generated merge/revert subjects without blocking git operations
  if (/^(Merge |Revert "|fixup! |squash! )/.test(subject)) {
    return { valid: true, subject };
  }

  const match = subject.match(COMMIT_MSG_REGEX);
  if (!match) {
    return {
      valid: false,
      subject,
      reason: `Invalid commit prefix or format. Subject must start with one of: ${COMMIT_PREFIXES.join(", ")} followed by ": <description>".`,
    };
  }

  const prefix = match[1] as CommitPrefix;
  const description = match[2].trim();
  if (description.length < 3) {
    return {
      valid: false,
      subject,
      reason: "Commit description is too short (minimum 3 characters after prefix).",
    };
  }

  return {
    valid: true,
    prefix,
    description,
    subject,
  };
}
