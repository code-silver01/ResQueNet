#!/usr/bin/env node
import path from "path";
import { generateReadmeFile } from "./generator";

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const check = args.includes("--check");
  const useLlm = args.includes("--llm") || process.env.RESQNET_README_LLM === "1";

  const outIdx = args.indexOf("--output");
  const outputPath = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : "README.md";

  const res = await generateReadmeFile({
    rootDir: process.cwd(),
    outputPath,
    dryRun,
    check,
    useLlm,
  });

  if (check) {
    if (res.changed) {
      console.error(`[readme-generator] ${res.outputPath} is out of date. Run \`npm run readme:generate\`.`);
      process.exit(1);
    }
    console.log(`[readme-generator] ${res.outputPath} is up to date.`);
    process.exit(0);
  }

  if (dryRun) {
    console.log(`[readme-generator] Dry run complete (${res.content.length} bytes). Changed: ${res.changed}`);
    process.exit(0);
  }

  console.log(
    res.changed
      ? `[readme-generator] Updated ${res.outputPath} (${res.content.length} bytes).`
      : `[readme-generator] ${res.outputPath} already matches repository facts.`
  );
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).includes("cli.ts");
if (isMain) {
  main().catch((err) => {
    console.error("[readme-generator] Error:", err);
    process.exit(1);
  });
}
