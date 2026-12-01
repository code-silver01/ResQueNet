import fs from "fs";
import path from "path";
import assert from "assert";
import { spawn, ChildProcess } from "child_process";

// Load .env.local for test credentials
for (const fname of [".env.local", ".env"]) {
  const full = path.join(process.cwd(), fname);
  if (fs.existsSync(full)) {
    for (const line of fs.readFileSync(full, "utf-8").split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq > 0) {
        const k = t.slice(0, eq).trim();
        const v = t.slice(eq + 1).trim();
        if (!process.env[k]) process.env[k] = v;
      }
    }
  }
}

const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const AGENT_TOKEN = process.env.AGENT_TOKEN || "resqnet_local_agent_token_4f8e2a1c9b7d";
const DEVICE_TOKEN_NGO1 = process.env.DEVICE_TOKEN_NGO1 || "resqnet_local_pi_ngo1_token_8c3e5a7b9d1f";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function startTestServer(extraEnv: Record<string, string> = {}): ChildProcess {
  const env = {
    ...process.env,
    PORT: String(PORT),
    NGO_RESPONSE_TIMEOUT_SEC: "4",
    DEVICE_HOLD_SEC: "30",
    PLAYWRIGHT_HEADLESS: "true",
    ...extraEnv,
  };
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr?.on("data", (d) => console.error("[TEST-SERVER ERR]", d.toString().trim()));
  return child;
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/auth/me`);
      if (res.ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error("Test server did not become ready in time");
}

async function loginAs(role: string, username: string, password: string): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role, username, password }),
  });
  assert.strictEqual(res.status, 200, `Login failed for ${username}`);
  const setCookie = res.headers.get("set-cookie");
  const expectedName = `resqnet_session_${role}`;
  assert(setCookie && setCookie.includes(`${expectedName}=`), `Missing httpOnly cookie ${expectedName} for ${username}`);
  const match = setCookie.match(new RegExp(`${expectedName}=[^;]+`));
  return match![0];
}

async function runTests() {
  let proc: ChildProcess | null = startTestServer();
  try {
    await waitForServer();
    console.log("✓ Production test server ready on port", PORT);

    // 1. Role guards & Auth
    const unauthNgo = await fetch(`${BASE_URL}/api/ngo/requests`);
    assert.strictEqual(unauthNgo.status, 401, "Unauthenticated /api/ngo/requests must return 401");

    const citizenCookie = await loginAs("citizen", "citizen1", process.env.SEED_CITIZEN_PASSWORD || "citizen-demo-pass");
    const ngo1Cookie = await loginAs("ngo", "ngo1", process.env.SEED_NGO1_PASSWORD || "ngo1-demo-pass");
    const ngo2Cookie = await loginAs("ngo", "ngo2", process.env.SEED_NGO2_PASSWORD || "ngo2-demo-pass");
    const ngo3Cookie = await loginAs("ngo", "ngo3", process.env.SEED_NGO3_PASSWORD || "ngo3-demo-pass");
    const districtCookie = await loginAs("district", "district1", process.env.SEED_DISTRICT_PASSWORD || "district-demo-pass");

    const wrongRoleApi = await fetch(`${BASE_URL}/api/district/requests`, {
      headers: { Cookie: citizenCookie },
    });
    assert.strictEqual(wrongRoleApi.status, 403, "Citizen calling district API must get 403");

    const wrongRolePage = await fetch(`${BASE_URL}/district`, {
      headers: { Cookie: citizenCookie },
      redirect: "manual",
    });
    assert(wrongRolePage.status >= 300 && wrongRolePage.status < 400, "Wrong role page access must redirect");

    // Verify simultaneous multi-tab cookies in the same browser work cleanly while still guarding missing roles
    const combinedCookies = `${citizenCookie}; ${ngo1Cookie}`;
    const [citWithBoth, ngoWithBoth, distBlocked] = await Promise.all([
      fetch(`${BASE_URL}/api/citizen/requests`, { headers: { Cookie: combinedCookies } }),
      fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: combinedCookies } }),
      fetch(`${BASE_URL}/api/district/requests`, { headers: { Cookie: combinedCookies } }),
    ]);
    assert.strictEqual(citWithBoth.status, 200);
    assert.strictEqual(ngoWithBoth.status, 200);
    assert.strictEqual(distBlocked.status, 403, "District route must still reject Citizen+NGO cookie jar with 403");
    console.log("✓ Test 1 passed: Role auth, multi-tab role cookies, 401/403 API & page redirects");

    // Clean state
    const reset1 = await fetch(`${BASE_URL}/api/demo/reset`, {
      method: "POST",
      headers: { Cookie: districtCookie },
    });
    assert.strictEqual(reset1.status, 200);

    // 2. Scene 1 (with deferred broadcast: request ID generated first, timer starts only on explicit broadcast)
    const submitRes = await fetch(`${BASE_URL}/api/intake/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: citizenCookie },
      body: JSON.stringify({
        incident_type: "flood",
        people_count: 4,
        location_text: "Near Flooded Road Sector 5",
        needs: ["water_rescue", "medical"],
        mobility_assistance_count: 1,
        injuries_text: "2 injured, 1 elderly wheelchair",
        medical_consent: true,
        deferBroadcast: true,
      }),
    });
    assert.strictEqual(submitRes.status, 200);
    const submitData = await submitRes.json();
    const rq1 = submitData.requestId as string;
    assert(rq1.startsWith("RQ-"), `Expected RQ-####, got ${rq1}`);
    assert.strictEqual(submitData.status, "SUBMITTED");
    assert.strictEqual(submitData.expiresAt, null);

    // Before broadcast button is pressed, Pi stays OFF
    const piBeforeBroadcast = await (
      await fetch(`${BASE_URL}/api/device/state`, { headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}` } })
    ).json();
    assert.strictEqual(piBeforeBroadcast.led, "OFF");

    // Start broadcast -> 60s timer starts now
    const broadcastRes = await fetch(`${BASE_URL}/api/citizen/requests/${rq1}/broadcast`, {
      method: "POST",
      headers: { Cookie: citizenCookie },
    });
    assert.strictEqual(broadcastRes.status, 200);

    for (const [label, cookie] of [["NGO1", ngo1Cookie], ["NGO2", ngo2Cookie], ["NGO3", ngo3Cookie]] as const) {
      const r = await fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: cookie } });
      const d = await r.json();
      const found = d.requests.find((x: any) => x.id === rq1);
      assert(found && found.view_status === "NEW" && found.seconds_left > 0, `${label} should see NEW with countdown`);
    }

    const piRedRes = await fetch(`${BASE_URL}/api/device/state`, {
      headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}` },
    });
    const piRed = await piRedRes.json();
    assert.strictEqual(piRed.led, "RED");
    assert.strictEqual(piRed.buzzer, true);
    assert.strictEqual(piRed.request?.id, rq1);

    // Physical button accept
    const piAcceptRes = await fetch(`${BASE_URL}/api/device/accept`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${DEVICE_TOKEN_NGO1}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ request_id: rq1 }),
    });
    assert.strictEqual(piAcceptRes.status, 200);
    const piAccept = await piAcceptRes.json();
    const jobId = piAccept.job_id as string;

    // Next Pi poll -> GREEN, buzzer false
    const piGreenRes = await fetch(`${BASE_URL}/api/device/state`, {
      headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}` },
    });
    const piGreen = await piGreenRes.json();
    assert.strictEqual(piGreen.led, "GREEN");
    assert.strictEqual(piGreen.buzzer, false);

    // NGO statuses & Citizen status
    const n1Data = await (await fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: ngo1Cookie } })).json();
    const n2Data = await (await fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: ngo2Cookie } })).json();
    const n3Data = await (await fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: ngo3Cookie } })).json();
    assert.strictEqual(n1Data.requests.find((x: any) => x.id === rq1).view_status, "ACCEPTED");
    assert.strictEqual(n2Data.requests.find((x: any) => x.id === rq1).view_status, "CLAIMED_BY_OTHER");
    assert.strictEqual(n3Data.requests.find((x: any) => x.id === rq1).view_status, "CLAIMED_BY_OTHER");

    const citDetail = await (
      await fetch(`${BASE_URL}/api/citizen/requests/${rq1}`, { headers: { Cookie: citizenCookie } })
    ).json();
    assert.strictEqual(citDetail.request.status, "ACCEPTED");
    assert.strictEqual(citDetail.request.accepted_by_ngo_id, "NGO1");

    // Agent job lifecycle + human approval enforcement
    const claimRes = await fetch(`${BASE_URL}/api/agent/jobs/claim`, {
      method: "POST",
      headers: { Authorization: `Bearer ${AGENT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const claim = await claimRes.json();
    assert.strictEqual(claim.claimed, true);
    assert.strictEqual(claim.job.id, jobId);

    await fetch(`${BASE_URL}/api/agent/jobs/${jobId}/progress`, {
      method: "POST",
      headers: { Authorization: `Bearer ${AGENT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "AWAITING_APPROVAL",
        screenshot: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
        log: { ts: new Date().toISOString(), step: "FORM_FILLED", detail: "Filled NGO response portal" },
      }),
    });

    // Defense-in-depth: submitting before approval must return 403
    const unapprovedSubmit = await fetch(`${BASE_URL}/api/agent/jobs/${jobId}/result`, {
      method: "POST",
      headers: { Authorization: `Bearer ${AGENT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SUBMITTED", portal_ref: "NR-9999" }),
    });
    assert.strictEqual(unapprovedSubmit.status, 403, "Submitting unapproved job must fail with 403");

    // NGO1 approves
    const approveRes = await fetch(`${BASE_URL}/api/ngo/jobs/${jobId}/approve`, {
      method: "POST",
      headers: { Cookie: ngo1Cookie },
    });
    assert.strictEqual(approveRes.status, 200);

    // Worker sees approved=true and reports final NR-####
    const checkApproved = await (
      await fetch(`${BASE_URL}/api/agent/jobs/claim`, {
        method: "POST",
        headers: { Authorization: `Bearer ${AGENT_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      })
    ).json();
    assert.strictEqual(checkApproved.job.approved, true);

    const resultRes = await fetch(`${BASE_URL}/api/agent/jobs/${jobId}/result`, {
      method: "POST",
      headers: { Authorization: `Bearer ${AGENT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "SUBMITTED", portal_ref: "NR-4321" }),
    });
    assert.strictEqual(resultRes.status, 200);
    console.log("✓ Test 2 passed: Scene 1 end-to-end (broadcast -> Pi RED/accept/GREEN -> NGOs -> agent approval gate)");

    // 3. Concurrency: Web Accept (NGO2) and Device Accept (NGO1) fired simultaneously -> exactly one 200, one 409
    const sampleRes = await fetch(`${BASE_URL}/api/demo/sample-request`, {
      method: "POST",
      headers: { Cookie: districtCookie },
    });
    const sampleData = await sampleRes.json();
    const rqConcurrent = sampleData.requestId as string;

    const [rWeb, rPi] = await Promise.all([
      fetch(`${BASE_URL}/api/ngo/requests/${rqConcurrent}/accept`, {
        method: "POST",
        headers: { Cookie: ngo2Cookie },
      }),
      fetch(`${BASE_URL}/api/device/accept`, {
        method: "POST",
        headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}`, "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: rqConcurrent }),
      }),
    ]);

    const statuses = [rWeb.status, rPi.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);
    console.log("✓ Test 3 passed: Atomic concurrency race ([200, 409] verified)");

    // 4. Scene 2 + Mid-Countdown Server Restart -> DB-driven escalation -> District queue + Pi AMBER + packet_fields
    await fetch(`${BASE_URL}/api/demo/reset`, { method: "POST", headers: { Cookie: districtCookie } });
    const sample2Res = await fetch(`${BASE_URL}/api/demo/sample-request`, {
      method: "POST",
      headers: { Cookie: districtCookie },
    });
    const rq2 = (await sample2Res.json()).requestId as string;

    // Kill and restart server mid-countdown to prove expiry is 100% DB-driven
    await sleep(1000);
    proc.kill();
    proc = null;
    await sleep(3500); // Total > 4s timeout while server was stopped!
    proc = startTestServer();
    await waitForServer();

    const piAmberRes = await fetch(`${BASE_URL}/api/device/state`, {
      headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}` },
    });
    const piAmber = await piAmberRes.json();
    assert.strictEqual(piAmber.led, "AMBER", `Expected AMBER after escalation, got ${piAmber.led}`);
    assert.strictEqual(piAmber.buzzer, false);
    assert(piAmber.packet_fields && piAmber.packet_fields.request_id === rq2);
    assert.deepStrictEqual(Object.keys(piAmber.packet_fields), [
      "request_id",
      "incident",
      "emergency",
      "headcount",
      "injuries",
      "mobility",
      "status",
    ]);

    const distList = await (await fetch(`${BASE_URL}/api/district/requests`, { headers: { Cookie: districtCookie } })).json();
    assert(distList.requests.some((r: any) => r.id === rq2 && r.status === "ESCALATED"));

    const n1After = await (await fetch(`${BASE_URL}/api/ngo/requests`, { headers: { Cookie: ngo1Cookie } })).json();
    assert.strictEqual(n1After.requests.find((x: any) => x.id === rq2).view_status, "EXPIRED");

    const citAfter = await (await fetch(`${BASE_URL}/api/citizen/requests/${rq2}`, { headers: { Cookie: citizenCookie } })).json();
    assert.strictEqual(citAfter.request.status, "ESCALATED");
    console.log("✓ Test 4 passed: Scene 2 timeout + mid-countdown server restart + AMBER & 7-field packet");

    // 5. Reset returns everything to clean state
    await fetch(`${BASE_URL}/api/demo/reset`, { method: "POST", headers: { Cookie: districtCookie } });
    const piClean = await (
      await fetch(`${BASE_URL}/api/device/state`, { headers: { Authorization: `Bearer ${DEVICE_TOKEN_NGO1}` } })
    ).json();
    assert.strictEqual(piClean.led, "OFF");
    assert.strictEqual(piClean.buzzer, false);
    assert.strictEqual(piClean.packet_fields, null);
    console.log("✓ Test 5 passed: Demo reset returned system & Pi box to clean OFF state");
    console.log("\nALL ACCEPTANCE TESTS PASSED!");
  } finally {
    if (proc) proc.kill();
  }
}

runTests().catch((err) => {
  console.error("ACCEPTANCE TEST FAILED:", err);
  process.exit(1);
});
