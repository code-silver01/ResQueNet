import fs from "fs";
import path from "path";

// Load .env.local or .env when running standalone via `npm run seed`
for (const fname of [".env.local", ".env"]) {
  const full = path.join(process.cwd(), fname);
  if (fs.existsSync(full)) {
    const lines = fs.readFileSync(full, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq > 0) {
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim();
        if (!process.env[k]) process.env[k] = v;
      }
    }
  }
}

import { seedDatabase } from "../src/lib/db/seed";

async function main() {
  console.log("[RESQNET] Running database migrations and seed...");
  await seedDatabase({ forcePrint: true });
  console.log("[RESQNET] Seed complete.");
  process.exit(0);
}

main().catch((err) => {
  console.error("[RESQNET] Seed failed:", err);
  process.exit(1);
});
