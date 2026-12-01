import fs from "fs";
import path from "path";
import { chromium, Browser } from "playwright";
import { scoreResource, ScoredResource } from "../src/lib/scorer";

// Load .env.local or .env automatically for presenter laptop convenience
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

const BASE_URL = (process.env.BASE_URL || process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const AGENT_TOKEN = (process.env.AGENT_TOKEN || "").trim();
const POLL_MS = Number(process.env.AGENT_POLL_MS || 1500);
const HEADLESS = (process.env.PLAYWRIGHT_HEADLESS || "false").trim().toLowerCase() === "true";

if (!AGENT_TOKEN) {
  console.error("[AGENT WORKER] FATAL: AGENT_TOKEN env var is required.");
  process.exit(1);
}

async function apiPost(routePath: string, body: Record<string, unknown> = {}) {
  const res = await fetch(`${BASE_URL}${routePath}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${AGENT_TOKEN}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} non-JSON response from ${routePath}: ${text.slice(0, 120)}`);
  }
  if (!res.ok) {
    throw new Error(json.error || `HTTP ${res.status} from ${routePath}`);
  }
  return json;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function selectCategory(emergencyType: string, incidentType: string): string {
  const s = `${emergencyType} ${incidentType}`.toLowerCase();
  if (s.includes("water") || s.includes("flood") || s.includes("boat")) return "water_rescue";
  if (s.includes("medical") || s.includes("injur")) return "medical";
  if (s.includes("shelter")) return "shelter";
  return "general";
}

function parseNeedsList(incident: any, request: any): string[] {
  if (incident?.needs) {
    try {
      const parsed = JSON.parse(String(incident.needs));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
  }
  if (request?.emergency_type) {
    return String(request.emergency_type)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return ["water_rescue"];
}

async function processClaimedJob(claim: any) {
  const { job, request, incident, resources, ngo, medicalProfile } = claim;
  const jobId = job.id as string;
  const requestId = request?.id || job.request_id;
  console.log(`[AGENT] Claimed job ${jobId} for ${requestId} (NGO: ${ngo?.id || job.ngo_id})`);

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({
      headless: HEADLESS,
      slowMo: HEADLESS ? 0 : 250,
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    const page = await context.newPage();

    // 1. Visibly inspect Rescue & Shelter directories before scoring against citizen report
    await page.goto(`${BASE_URL}/portals/rescue`, { waitUntil: "domcontentloaded", timeout: 12000 });
    await sleep(300);
    await apiPost(`/api/agent/jobs/${jobId}/progress`, {
      status: "RUNNING",
      log: {
        ts: new Date().toISOString(),
        step: "OPENED_RESCUE_DIRECTORY",
        detail: `Visited ${BASE_URL}/portals/rescue to verify available strike teams`,
      },
    });

    await page.goto(`${BASE_URL}/portals/shelters`, { waitUntil: "domcontentloaded", timeout: 12000 });
    await sleep(300);

    // 2. Deterministic RescueMatch scoring directly from the citizen's reported incident
    const needs = parseNeedsList(incident, request);
    const mobilityCount = Number(
      incident?.mobility_assistance_count ??
        (String(request?.mobility_needs || "").toLowerCase().includes("wheelchair") ? 1 : 0)
    );
    const lat = Number(incident?.lat ?? 28.62);
    const lng = Number(incident?.lng ?? 77.21);

    const scored: ScoredResource[] = Array.isArray(resources)
      ? resources
          .map((r: any) =>
            scoreResource(r, {
              needs,
              lat,
              lng,
              mobilityAssistanceCount: mobilityCount,
              medicalUrgent: needs.includes("medical") || needs.includes("water_rescue"),
            })
          )
          .sort((a, b) => b.totalScore - a.totalScore)
      : [];

    const topMatch = scored.find((s) => s.hardFilterPassed) || scored[0];
    const topShelter = scored.find((s) => s.resource.type === "shelter" && s.hardFilterPassed);
    const eliminatedShelters = scored
      .filter((s) => s.resource.type === "shelter" && !s.hardFilterPassed)
      .map((s) => s.resource.name);

    const matchedLabel = topMatch
      ? `${topMatch.resource.name} (${topMatch.totalScore}/100 pts, ${topMatch.distanceKm} km)`
      : `${ngo?.name || job.ngo_id} Direct Unit`;

    await apiPost(`/api/agent/jobs/${jobId}/progress`, {
      status: "RUNNING",
      log: {
        ts: new Date().toISOString(),
        step: "RESCUEMATCH_SCORED",
        detail: `Matched ${matchedLabel} for [${needs.join(", ")}]${
          mobilityCount > 0 && eliminatedShelters.length > 0
            ? `; wheelchair filter eliminated: ${eliminatedShelters.join(", ")}`
            : ""
        }`,
      },
    });

    // 3. Open NGO Response Portal and populate EVERY field from citizen's report + match
    const portalUrl = `${BASE_URL}/portals/ngo-response?rq_id=${encodeURIComponent(requestId)}`;
    await page.goto(portalUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForSelector("#submit-ngo-response-btn", { timeout: 10000 });

    const workerStr = ngo ? `${ngo.worker_name} (${ngo.id})` : String(job.ngo_id);
    const category = selectCategory(String(request?.emergency_type || ""), String(request?.incident_type || ""));
    const eta = topMatch ? `${Math.max(5, Math.round(topMatch.distanceKm * 4 + 5))} mins` : "12 mins";
    const incidentSummary = `${request?.headcount || incident?.people_count || 1} People @ ${
      request?.location_text || incident?.location_text || "Reported Location"
    }`;

    const notesParts = [
      `Reported: ${request?.incident_type || incident?.incident_type || "flood"} | Priority: ${
        incident?.priority_score ?? "N/A"
      }/15`,
      `Needs: ${needs.join(", ")}`,
      `Injuries: ${request?.injuries || incident?.injuries_text || "None"}`,
      `Mobility: ${request?.mobility_needs || "None"}`,
    ];
    if (topShelter) {
      notesParts.push(`Accessible Shelter Match: ${topShelter.resource.name} (${topShelter.distanceKm} km)`);
    }
    if (Number(request?.medical_consent) === 1 && medicalProfile) {
      notesParts.push(
        `Consented Medical Note: ${medicalProfile.name} (${medicalProfile.blood_type}), Allergies: ${medicalProfile.allergies}, Conditions: ${medicalProfile.conditions}`
      );
    }

    await page.fill("#ngo_request_id", String(requestId));
    await page.fill("#ngo_assigned_worker", workerStr);
    await page.fill("#ngo_matched_resource", matchedLabel);
    await page.fill("#ngo_incident_summary", incidentSummary);
    await page.selectOption("#ngo_emergency_category", category);
    await page.fill("#ngo_eta", eta);
    await page.fill("#ngo_notes", notesParts.join(" | "));
    await sleep(400);

    const preBuf = await page.screenshot({ type: "jpeg", quality: 75 });
    const preDataUrl = `data:image/jpeg;base64,${preBuf.toString("base64")}`;

    await apiPost(`/api/agent/jobs/${jobId}/progress`, {
      status: "AWAITING_APPROVAL",
      screenshot: preDataUrl,
      log: {
        ts: new Date().toISOString(),
        step: "FORM_FILLED_STOPPED",
        detail: `Populated /portals/ngo-response from ${requestId} (${incidentSummary}, Matched: ${matchedLabel}). Halted for supervisor approval.`,
      },
    });

    console.log(`[AGENT] Job ${jobId} AWAITING_APPROVAL — polling until human approves...`);

    // NEVER submit without explicit human approval
    let approved = false;
    while (!approved) {
      await sleep(1000);
      const statusCheck = await apiPost("/api/agent/jobs/claim", { jobId });
      if (statusCheck?.job?.approved) {
        approved = true;
        break;
      }
      if (statusCheck?.job?.status === "FAILED") {
        throw new Error("Job cancelled/marked failed externally");
      }
    }

    console.log(`[AGENT] Job ${jobId} APPROVED! Clicking submit button...`);
    await page.click("#submit-ngo-response-btn");
    await page.waitForSelector("#ngo-confirmation-ref", { timeout: 10000 });
    await sleep(300);

    const refText = (
      await page.evaluate(() => {
        const el = document.getElementById("ngo-confirmation-ref");
        return el ? el.textContent?.trim() || "" : "";
      })
    ).trim();

    const finalBuf = await page.screenshot({ type: "jpeg", quality: 75 });
    const finalDataUrl = `data:image/jpeg;base64,${finalBuf.toString("base64")}`;

    if (!/^NR-\d+$/.test(refText)) {
      await apiPost(`/api/agent/jobs/${jobId}/result`, {
        status: "FAILED",
        screenshot: finalDataUrl,
        error: `Missing valid portal confirmation ref (got "${refText}")`,
        log: {
          ts: new Date().toISOString(),
          step: "SUBMISSION_FAILED",
          detail: "Portal did not render a valid NR-#### confirmation reference.",
        },
      });
      console.error(`[AGENT] Job ${jobId} FAILED: no valid reference.`);
      return;
    }

    await apiPost(`/api/agent/jobs/${jobId}/result`, {
      status: "SUBMITTED",
      portal_ref: refText,
      screenshot: finalDataUrl,
      log: {
        ts: new Date().toISOString(),
        step: "PORTAL_SUBMITTED",
        detail: `Submitted NGO response portal and verified reference ${refText}.`,
      },
    });
    console.log(`[AGENT] Job ${jobId} SUBMITTED successfully! Reference: ${refText}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[AGENT] Error running job ${jobId}:`, msg);
    try {
      await apiPost(`/api/agent/jobs/${jobId}/result`, {
        status: "FAILED",
        error: msg,
        log: { ts: new Date().toISOString(), step: "WORKER_ERROR", detail: msg },
      });
    } catch {}
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

async function main() {
  console.log(`[AGENT WORKER] Connected to ${BASE_URL} (headless=${HEADLESS}). Polling every ${POLL_MS}ms...`);
  while (true) {
    try {
      const res = await apiPost("/api/agent/jobs/claim", {});
      if (res.claimed && res.job) {
        await processClaimedJob(res);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[AGENT WORKER] Poll warning: ${msg}`);
    }
    await sleep(POLL_MS);
  }
}

main();
