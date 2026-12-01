import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { classifyDiffRules, classifyDiffWithOptionalLlm, validateCommitMessage } from "./commit-classifier/classifier";
import { applyPrepareCommitMsg } from "./commit-classifier/cli";
import { filterSensitiveSnapshot, isSensitiveFilePath } from "./commit-classifier/security";
import { COMMIT_PREFIXES, DiffSnapshot } from "./commit-classifier/types";
import { analyzeRepository } from "./readme-generator/analyzer";
import { buildPersonalizedReadme, generateReadmeFile } from "./readme-generator/generator";

function makeDiff(filePath: string, addedLines: string[], removedLines: string[] = []): string {
  return [
    `diff --git a/${filePath} b/${filePath}`,
    `index 1111111..2222222 100644`,
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,3 +1,${addedLines.length + 1} @@`,
    ...removedLines.map((l) => `-${l}`),
    ...addedLines.map((l) => `+${l}`),
  ].join("\n");
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

async function run() {
  console.log("\nRunning RESQNET wHACKiest Challenge 1 Test Suite...\n");

  // 1. All 9 Commit Categories
  await test("1.1 classifies `whack` (new feature: offline emergency reporting)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "A", path: "src/app/api/citizen/offline/route.ts", additions: 42, deletions: 0 }],
      diffText: makeDiff("src/app/api/citizen/offline/route.ts", [
        "export async function POST(req: Request) {",
        "  // Support offline emergency reporting queue sync",
        "  return Response.json({ queued: true });",
        "}",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.status, "ok");
    assert.strictEqual(res.prefix, "whack");
    assert.ok(res.suggestedMessage?.startsWith("whack: "));
  });

  await test("1.2 classifies `unbreak` (bug fix: prevent duplicate NGO accept)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "src/lib/coordination.ts", additions: 8, deletions: 3 }],
      diffText: makeDiff(
        "src/lib/coordination.ts",
        [
          "// Prevent race condition when multiple NGOs accept concurrently",
          "WHERE id = ? AND status = 'BROADCAST'",
          "if (upd.changes !== 1) return { ok: false, error: 'Already accepted' };",
        ],
        ["WHERE id = ?"]
      ),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "unbreak");
    assert.ok(res.subsystems.includes("Emergency Dispatch & Scoring"));
  });

  await test("1.3 classifies `polish` (UI/UX improvements)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "src/components/Navbar.tsx", additions: 14, deletions: 8 }],
      diffText: makeDiff("src/components/Navbar.tsx", [
        '<header className="bg-[#FFF8F2]/90 backdrop-blur-md transition-colors hover:bg-[#FCECE0]" aria-label="Primary">',
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "polish");
  });

  await test("1.4 classifies `brainwave` (AI/ML duplicate emergency detection)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "A", path: "src/lib/ml/duplicateDetector.ts", additions: 65, deletions: 0 }],
      diffText: makeDiff("src/lib/ml/duplicateDetector.ts", [
        "export function computeDuplicateEmergencyScore(a: number[], b: number[]) {",
        "  // Cosine similarity over emergency embeddings for duplicate emergency detection",
        "  return cosineSimilarity(a, b);",
        "}",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "brainwave");
    assert.ok(res.suggestedMessage?.startsWith("brainwave: "));
  });

  await test("1.5 classifies `experiment` (experimental prototype)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "A", path: "experiments/mesh-relay/proto.ts", additions: 25, deletions: 0 }],
      diffText: makeDiff("experiments/mesh-relay/proto.ts", [
        "// Experimental proof-of-concept sandbox for BLE relay",
        "export const prototypeFlag = true;",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "experiment");
  });

  await test("1.6 classifies `blueprint` (architecture & refactoring)", () => {
    const snap: DiffSnapshot = {
      files: [
        { status: "M", path: "src/lib/db/index.ts", additions: 25, deletions: 20 },
        { status: "M", path: "src/lib/db/schema.sql", additions: 14, deletions: 10 },
      ],
      diffText: makeDiff("src/lib/db/index.ts", [
        "// Restructure and decouple database adapter abstraction for Turso & SQLite migration",
        "export interface DbAdapterPipeline { runMigration(): Promise<void>; }",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "blueprint");
  });

  await test("1.7 classifies `scribble` (documentation)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "pi-device/README.md", additions: 12, deletions: 2 }],
      diffText: makeDiff("pi-device/README.md", ["Document GPIO 18 active buzzer wiring and SSH setup."]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "scribble");
  });

  await test("1.8 classifies `tune` (performance improvement: Raspberry Pi polling)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "pi-device/resqnet_box.py", additions: 5, deletions: 3 }],
      diffText: makeDiff("pi-device/resqnet_box.py", [
        "# Optimize Raspberry Pi polling interval to cut API latency and CPU overhead",
        "POLL_INTERVAL = float(os.environ.get('POLL_INTERVAL', '0.75'))",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "tune");
  });

  await test("1.9 classifies `checkpoint` (testing & validation)", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "scripts/acceptance-tests.ts", additions: 22, deletions: 0 }],
      diffText: makeDiff("scripts/acceptance-tests.ts", [
        "assert.strictEqual(acceptedResp.status, 200);",
        "assert.strictEqual(duplicateResp.status, 409);",
      ]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.prefix, "checkpoint");
  });

  // 2. Mixed-file changes
  await test("2. handles mixed-file changes and surfaces alternatives", () => {
    const snap: DiffSnapshot = {
      files: [
        { status: "M", path: "src/components/Navbar.tsx", additions: 10, deletions: 4 },
        { status: "M", path: "pi-device/README.md", additions: 8, deletions: 1 },
        { status: "M", path: "scripts/acceptance-tests.ts", additions: 12, deletions: 0 },
      ],
      diffText: [
        makeDiff("src/components/Navbar.tsx", ['className="transition-colors bg-[#FFF8F2]"']),
        makeDiff("pi-device/README.md", ["Updated Pi documentation."]),
        makeDiff("scripts/acceptance-tests.ts", ["assert.ok(res.ok);"]),
      ].join("\n"),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.isMixedChanges, true);
    assert.ok(res.alternatives.length >= 1);
    assert.ok(res.confidenceLevel !== "high");
  });

  // 3. Low-confidence handling + prepare-commit-msg review gate
  await test("3. handles low-confidence ambiguous diff without silent guessing", () => {
    const snap: DiffSnapshot = {
      files: [{ status: "M", path: "misc/notes.config", additions: 1, deletions: 1 }],
      diffText: makeDiff("misc/notes.config", ["value = 2"], ["value = 1"]),
    };
    const res = classifyDiffRules(snap);
    assert.strictEqual(res.confidenceLevel, "low");
    assert.ok(res.alternatives.length >= 1);

    const tmpFile = path.join(os.tmpdir(), `resqnet_msg_${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, "# Please enter the commit message\n", "utf-8");
    try {
      applyPrepareCommitMsg(tmpFile, undefined, res);
      const written = fs.readFileSync(tmpFile, "utf-8");
      assert.ok(written.includes("[LOW CONFIDENCE]"));
      // Non-comment lines should still be empty so developer must consciously select/edit
      const activeLines = written
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0 && !l.trimStart().startsWith("#"));
      assert.strictEqual(activeLines.length, 0);
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  await test("3.2 preserves explicit `-m` commit messages in prepare-commit-msg", () => {
    const tmpFile = path.join(os.tmpdir(), `resqnet_msg_m_${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, "whack: custom author message\n", "utf-8");
    try {
      const dummy = classifyDiffRules({
        files: [{ status: "M", path: "README.md", additions: 2, deletions: 0 }],
        diffText: makeDiff("README.md", ["extra docs"]),
      });
      applyPrepareCommitMsg(tmpFile, "message", dummy);
      assert.strictEqual(fs.readFileSync(tmpFile, "utf-8"), "whack: custom author message\n");
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  // 4. Empty staged changes
  await test("4. handles empty staged changes gracefully", async () => {
    const res = await classifyDiffWithOptionalLlm({ files: [], diffText: "" }, { useLlm: false });
    assert.strictEqual(res.status, "empty");
    assert.strictEqual(res.prefix, null);
    assert.strictEqual(res.suggestedMessage, null);
  });

  // 5. Sensitive file exclusion & secret redaction
  await test("5. excludes sensitive files (.env, keys, credentials) and scrubs secrets", () => {
    assert.strictEqual(isSensitiveFilePath(".env.local"), true);
    assert.strictEqual(isSensitiveFilePath(".env"), true);
    assert.strictEqual(isSensitiveFilePath("keys/server.pem"), true);
    assert.strictEqual(isSensitiveFilePath("credentials.json"), true);
    assert.strictEqual(isSensitiveFilePath(".env.local.example"), false);

    const mixedSensitive: DiffSnapshot = {
      files: [
        { status: "M", path: ".env.local", additions: 2, deletions: 0 },
        { status: "A", path: "secrets/device.key", additions: 4, deletions: 0 },
        { status: "M", path: "src/lib/coordination.ts", additions: 3, deletions: 1 },
      ],
      diffText: [
        makeDiff(".env.local", ["GEMINI_API_KEY=AIzaSyDummySecretValue1234567890"]),
        makeDiff("secrets/device.key", ["-----BEGIN PRIVATE KEY-----"]),
        makeDiff("src/lib/coordination.ts", [
          "// Fix timeout fallback with Bearer token_abcdef123456 redacted cleanly",
        ]),
      ].join("\n"),
    };

    const filtered = filterSensitiveSnapshot(mixedSensitive);
    assert.deepStrictEqual(filtered.excludedSensitiveFiles, [".env.local", "secrets/device.key"]);
    assert.strictEqual(filtered.safeFiles.length, 1);
    assert.ok(!filtered.safeDiffText.includes("AIzaSyDummySecretValue1234567890"));
    assert.ok(!filtered.safeDiffText.includes("BEGIN PRIVATE KEY"));
    assert.ok(!filtered.safeDiffText.includes("token_abcdef123456"));
    assert.ok(filtered.safeDiffText.includes("[REDACTED_TOKEN]"));

    const res = classifyDiffRules(mixedSensitive);
    assert.deepStrictEqual(res.excludedSensitiveFiles, [".env.local", "secrets/device.key"]);
    assert.deepStrictEqual(res.analyzedFiles, ["src/lib/coordination.ts"]);

    // When ONLY sensitive files are staged
    const onlySensitive = classifyDiffRules({
      files: [{ status: "M", path: ".env.local", additions: 1, deletions: 0 }],
      diffText: makeDiff(".env.local", ["SESSION_SECRET=supersecretvalue12345"]),
    });
    assert.strictEqual(onlySensitive.status, "only_sensitive");
    assert.strictEqual(onlySensitive.prefix, null);
  });

  // 6. Commit message validation (valid & invalid)
  await test("6. validates commit messages strictly against the 9 wHACKiest prefixes", () => {
    for (const p of COMMIT_PREFIXES) {
      const ok = validateCommitMessage(`${p}: implement feature or update for ${p}\n# comment line`);
      assert.strictEqual(ok.valid, true, `Expected prefix ${p} to validate`);
      assert.strictEqual(ok.prefix, p);
    }

    assert.strictEqual(validateCommitMessage("feat: unsupported standard prefix").valid, false);
    assert.strictEqual(validateCommitMessage("WHACK: wrong case prefix").valid, false);
    assert.strictEqual(validateCommitMessage("whack missing colon separator").valid, false);
    assert.strictEqual(validateCommitMessage("whack: ab").valid, false);
    assert.strictEqual(validateCommitMessage("# only git comments\n").valid, false);
    assert.strictEqual(validateCommitMessage("").valid, false);
  });

  // 7. README generation (real repo + incomplete metadata + secret non-leak + content preservation)
  await test("7.1 generates accurate RESQNET README without leaking secrets or inventing absent ML models", async () => {
    const repoRoot = process.cwd();
    const analysis = analyzeRepository(repoRoot);
    assert.ok(analysis.uiRoutes.includes("/"));
    assert.ok(analysis.apiRoutes.includes("/api/device/state"));
    assert.strictEqual(analysis.hardware.present, true);
    assert.strictEqual(analysis.hardware.rfTransmissionDisabled, true);

    const existingSample = `# Old\n\n## License\n\nMIT License preserved.\n\n<!-- RESQNET:PRESERVE:START -->\nCustom hackathon note.\n<!-- RESQNET:PRESERVE:END -->\n`;
    const readme = await buildPersonalizedReadme(analysis, existingSample, { useLlm: false });

    assert.ok(readme.includes("Raspberry Pi"));
    assert.ok(readme.includes("CRC-16/CCITT-FALSE"));
    assert.ok(readme.includes("RF TRANSMISSION DISABLED"));
    assert.ok(readme.includes("GEMINI_API_KEY"));
    assert.ok(readme.includes("ELEVENLABS_API_KEY"));
    // Verify no actual secret value from .env.local appears in README
    assert.ok(!readme.includes("sk_c35572fe"));
    assert.ok(!readme.includes("citizen-demo-pass"));
    // Verify preserved sections survived
    assert.ok(readme.includes("MIT License preserved."));
    assert.ok(readme.includes("Custom hackathon note."));
    // Verify trained ML models present in `ml_models/` are accurately reported as Implemented
    assert.ok(readme.includes("Duplicate Emergency Detection ML Model | Implemented"));
    assert.ok(readme.includes("Severity Prediction ML Model | Implemented"));
    assert.ok(readme.includes("Anomaly Detection ML Model | Implemented"));
  });

  await test("7.2 handles incomplete project metadata gracefully without inventing features", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "resqnet-incomplete-"));
    try {
      fs.writeFileSync(path.join(tmpDir, "package.json"), JSON.stringify({ name: "bare-node-app" }), "utf-8");
      const res = await generateReadmeFile({ rootDir: tmpDir, dryRun: true, useLlm: false });
      assert.ok(res.content.includes("# BARE-NODE-APP"));
      assert.ok(res.content.includes("No `pi-device/` hardware client detected"));
      assert.ok(res.content.includes("No npm scripts defined"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 8. GitHub Actions workflow configuration validation
  await test("8. validates .github/workflows/readme-generator.yml configuration", () => {
    const wfPath = path.join(process.cwd(), ".github", "workflows", "readme-generator.yml");
    assert.ok(fs.existsSync(wfPath), "Workflow file must exist");
    const yml = fs.readFileSync(wfPath, "utf-8");
    assert.ok(/push:\s*\n\s*branches:\s*\n\s*-\s*main/.test(yml));
    assert.ok(yml.includes("workflow_dispatch:"));
    assert.ok(yml.includes("contents: write"));
    assert.ok(yml.includes("pull-requests: write"));
    assert.ok(yml.includes("secrets.GEMINI_API_KEY"));
    assert.ok(yml.includes("scripts/readme-generator/cli.ts"));
    assert.ok(yml.includes("gh pr create"));
    assert.ok(!yml.includes("git push origin main"));
  });

  console.log(`\n✅ All ${passed} Challenge 1 tests passed.\n`);
}

run().catch((err) => {
  console.error("\n❌ Challenge 1 test failed:", err);
  process.exit(1);
});
