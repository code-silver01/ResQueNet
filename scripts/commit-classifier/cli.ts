#!/usr/bin/env node
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { classifyDiffWithOptionalLlm, validateCommitMessage } from "./classifier";
import { ClassificationResult, COMMIT_PREFIXES, DiffSnapshot, PREFIX_DESCRIPTIONS, StagedFileStat } from "./types";

const CACHE_FILE_NAME = "RESQNET_COMMIT_SUGGESTION.json";

function getGitDir(): string | null {
  try {
    const out = execSync("git rev-parse --git-dir", { encoding: "utf-8" }).trim();
    return path.resolve(process.cwd(), out);
  } catch {
    return null;
  }
}

export function readStagedSnapshot(cwd = process.cwd()): DiffSnapshot {
  const numstatRaw = execSync("git diff --cached --numstat --no-renames", {
    cwd,
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const statusRaw = execSync("git diff --cached --name-status --no-renames", {
    cwd,
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const diffText = execSync("git diff --cached --unified=3", {
    cwd,
    encoding: "utf-8",
    maxBuffer: 15 * 1024 * 1024,
  });

  const statusMap = new Map<string, string>();
  for (const line of statusRaw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [st, ...rest] = line.split("\t");
    const filePath = rest.join("\t").trim();
    if (filePath) statusMap.set(filePath, st.trim());
  }

  const files: StagedFileStat[] = [];
  for (const line of numstatRaw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [addStr, delStr, ...rest] = line.split("\t");
    const filePath = rest.join("\t").trim();
    if (!filePath) continue;
    files.push({
      status: statusMap.get(filePath) || "M",
      path: filePath,
      additions: addStr === "-" ? 0 : Number(addStr) || 0,
      deletions: delStr === "-" ? 0 : Number(delStr) || 0,
    });
  }

  return { files, diffText };
}

function saveSuggestionCache(result: ClassificationResult) {
  const gitDir = getGitDir();
  if (!gitDir) return;
  try {
    fs.writeFileSync(path.join(gitDir, CACHE_FILE_NAME), JSON.stringify(result, null, 2), "utf-8");
  } catch {
    // Non-fatal cache write failure
  }
}

function loadSuggestionCache(): ClassificationResult | null {
  const gitDir = getGitDir();
  if (!gitDir) return null;
  const p = path.join(gitDir, CACHE_FILE_NAME);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8")) as ClassificationResult;
  } catch {
    return null;
  }
}

function printBanner(result: ClassificationResult) {
  const line = "─".repeat(66);
  console.log(`\n${line}`);
  console.log("  RESQNET wHACKiest Commit Classifier");
  console.log(line);

  if (result.excludedSensitiveFiles.length > 0) {
    console.log(
      `  [SECURITY] Excluded sensitive file(s) from analysis: ${result.excludedSensitiveFiles.join(", ")}`
    );
  }

  if (result.status === "empty") {
    console.log("  No staged changes found. Stage files with `git add <paths>` first.");
    console.log(`${line}\n`);
    return;
  }

  if (result.status === "only_sensitive") {
    console.log("  [SECURITY WARNING] Only sensitive files are staged; unstage secrets before committing.");
    console.log(`  Allowed prefixes: ${COMMIT_PREFIXES.join(", ")}`);
    console.log(`${line}\n`);
    return;
  }

  const pct = Math.round(result.confidence * 100);
  console.log(`  Files (${result.analyzedFiles.length}): ${result.analyzedFiles.join(", ")}`);
  if (result.subsystems.length > 0) {
    console.log(`  Subsystems    : ${result.subsystems.join(" • ")}`);
  }
  console.log(`  Suggested     : ${result.suggestedMessage}`);
  console.log(
    `  Confidence    : ${result.confidenceLevel.toUpperCase()} (${pct}%) [${result.source}]${
      result.isMixedChanges ? " [MIXED CHANGES]" : ""
    }`
  );
  console.log(`  Rationale     : ${result.reasons.join("; ")}`);

  if (result.alternatives.length > 0) {
    console.log("  Alternatives  :");
    for (const alt of result.alternatives) {
      console.log(`    - ${alt.suggestedMessage} (${alt.reasons[0] || PREFIX_DESCRIPTIONS[alt.prefix]})`);
    }
  }

  if (result.confidenceLevel === "low" || result.isMixedChanges) {
    console.log("  [ACTION] Confidence is low or changes span multiple concerns.");
    console.log("           Please review, choose a prefix, or edit the message before finalizing commit.");
  }
  console.log(`${line}\n`);
}

export function applyPrepareCommitMsg(
  commitMsgPath: string,
  commitSource: string | undefined,
  suggestion: ClassificationResult
): void {
  // Never overwrite explicit `-m`, merge, squash, or amend messages.
  if (commitSource === "message" || commitSource === "merge" || commitSource === "squash" || commitSource === "commit") {
    return;
  }
  if (!fs.existsSync(commitMsgPath)) return;

  const existing = fs.readFileSync(commitMsgPath, "utf-8");
  const lines = existing.split(/\r?\n/);
  const hasExistingSubject = lines.some((l) => l.trim().length > 0 && !l.trimStart().startsWith("#"));
  if (hasExistingSubject) return;

  const hintLines: string[] = [];
  if (suggestion.status === "ok" && suggestion.suggestedMessage) {
    if (suggestion.confidenceLevel === "low") {
      // Low confidence: leave uncommented draft empty so developer must explicitly choose/uncomment instead of guessing
      hintLines.push("");
      hintLines.push("# [LOW CONFIDENCE] RESQNET classifier could not determine a high-confidence intent.");
      hintLines.push("# Uncomment ONE suggestion below or write your own `<prefix>: <short description>`:");
      hintLines.push(`# ${suggestion.suggestedMessage}`);
      for (const alt of suggestion.alternatives) {
        hintLines.push(`# ${alt.suggestedMessage}`);
      }
    } else {
      hintLines.push(suggestion.suggestedMessage);
      hintLines.push("");
      hintLines.push(
        `# RESQNET Suggestion (${suggestion.confidenceLevel.toUpperCase()} ${Math.round(
          suggestion.confidence * 100
        )}%): edit freely before saving.`
      );
      if (suggestion.subsystems.length > 0) {
        hintLines.push(`# Subsystems: ${suggestion.subsystems.join(", ")}`);
      }
      if (suggestion.alternatives.length > 0) {
        hintLines.push("# Alternatives:");
        for (const alt of suggestion.alternatives) {
          hintLines.push(`#   ${alt.suggestedMessage}`);
        }
      }
    }
  } else {
    hintLines.push("# Allowed wHACKiest prefixes: " + COMMIT_PREFIXES.join(", "));
  }

  fs.writeFileSync(commitMsgPath, `${hintLines.join("\n")}\n${existing}`, "utf-8");
}

async function runCli() {
  const args = process.argv.slice(2);
  const modeIdx = args.indexOf("--mode");
  const mode = modeIdx >= 0 ? args[modeIdx + 1] : "analyze";
  const posArgs = args.filter((_, idx) => idx !== modeIdx && idx !== modeIdx + 1 && args[idx] !== "--llm");
  const useLlm = args.includes("--llm") || process.env.RESQNET_CLASSIFIER_LLM === "1";

  if (mode === "pre-commit" || mode === "analyze") {
    const snapshot = readStagedSnapshot();
    const result = await classifyDiffWithOptionalLlm(snapshot, { useLlm });
    saveSuggestionCache(result);
    printBanner(result);
    // pre-commit never silently fails just because changes are low-confidence; developer edits commit message.
    process.exit(0);
  }

  if (mode === "prepare-commit-msg") {
    const [commitMsgPath, commitSource] = posArgs;
    if (!commitMsgPath) process.exit(0);
    let suggestion = loadSuggestionCache();
    if (!suggestion) {
      const snapshot = readStagedSnapshot();
      suggestion = await classifyDiffWithOptionalLlm(snapshot, { useLlm });
      saveSuggestionCache(suggestion);
    }
    applyPrepareCommitMsg(commitMsgPath, commitSource, suggestion);
    process.exit(0);
  }

  if (mode === "commit-msg") {
    const [commitMsgPath] = posArgs;
    if (!commitMsgPath || !fs.existsSync(commitMsgPath)) {
      console.error("[commit-msg] Commit message file not found.");
      process.exit(1);
    }
    const content = fs.readFileSync(commitMsgPath, "utf-8");
    const validation = validateCommitMessage(content);
    if (!validation.valid) {
      console.error("\n[commit-msg] Commit rejected — invalid wHACKiest commit format.");
      console.error(`  Subject : "${validation.subject}"`);
      console.error(`  Reason  : ${validation.reason}`);
      console.error("  Allowed :");
      for (const p of COMMIT_PREFIXES) {
        console.error(`    - ${p.padEnd(10)} (${PREFIX_DESCRIPTIONS[p]})`);
      }
      const cached = loadSuggestionCache();
      if (cached?.suggestedMessage) {
        console.error(`\n  Suggested from staged diff: ${cached.suggestedMessage}`);
      }
      console.error("");
      process.exit(1);
    }
    console.log(`[commit-msg] Validated "${validation.subject}" (${PREFIX_DESCRIPTIONS[validation.prefix!] || "git"})`);
    process.exit(0);
  }

  console.error(`Unknown mode: ${mode}`);
  process.exit(1);
}

// Run only when executed directly as CLI entry script
const isMain = process.argv[1] && path.resolve(process.argv[1]).includes("cli.ts");
if (isMain) {
  runCli().catch((err) => {
    console.error("[commit-classifier] Unexpected error:", err);
    process.exit(1);
  });
}
