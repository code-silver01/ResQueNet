import crypto from "crypto";
import { getDbClient } from "./index";
import { hashPassword, hashToken } from "../auth";

const globalForSeed = globalThis as unknown as {
  __resqnetSeeded?: boolean;
  __resqnetSeedPromise?: Promise<void>;
};

function generateRandomSecret(len = 12): string {
  return crypto.randomBytes(len).toString("base64url").slice(0, len);
}

export async function seedDatabase(options?: { forcePrint?: boolean }): Promise<void> {
  if (globalForSeed.__resqnetSeeded && !options?.forcePrint) return;
  if (globalForSeed.__resqnetSeedPromise && !options?.forcePrint) {
    return globalForSeed.__resqnetSeedPromise;
  }

  const run = async () => {
    const db = await getDbClient();
    const now = new Date().toISOString();

    // 1. Seed existing rescue/shelter/hospital resources if empty
    const resCount = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM resources");
    if (!resCount || Number(resCount.c) === 0) {
      const insertResource = `
        INSERT OR IGNORE INTO resources (id, name, type, lat, lng, capabilities, accessibility, capacity_text, source_type, confirmed, last_checked, portal_url, phone, address)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      await db.run(insertResource, [
        "r1",
        "Rapid Flood Response Unit",
        "rescue",
        28.6139,
        77.209,
        JSON.stringify(["water_rescue", "boat_rescue", "swift_water"]),
        JSON.stringify(["mobility_assistance", "stretcher"]),
        "Available (Boat units on standby)",
        "SIMULATED",
        1,
        now,
        "/portals/rescue",
        "1800-FLOOD-01",
        "NDRF Base, Delhi",
      ]);

      await db.run(insertResource, [
        "r2",
        "Metro Ambulance Service",
        "rescue",
        28.62,
        77.22,
        JSON.stringify(["medical", "ambulance", "first_aid"]),
        JSON.stringify(["wheelchair_accessible", "oxygen_equipped"]),
        "Available (4 Advanced Life Support Ambulances)",
        "SIMULATED",
        1,
        now,
        "/portals/rescue",
        "1800-MED-002",
        "City Hospital Annex",
      ]);

      await db.run(insertResource, [
        "r3",
        "General Rescue Team Alpha",
        "rescue",
        28.63,
        77.19,
        JSON.stringify(["transport", "evacuation", "search_rescue"]),
        JSON.stringify(["high_clearance_vehicle"]),
        "Available (High-water transport)",
        "SIMULATED",
        0,
        now,
        "/portals/rescue",
        "1800-RES-003",
        "Civil Defence HQ",
      ]);

      await db.run(insertResource, [
        "r4",
        "Community Boat Volunteers",
        "rescue",
        28.605,
        77.23,
        JSON.stringify(["water_rescue", "boat_rescue"]),
        JSON.stringify([]),
        "Partially Available (Volunteer dinghies)",
        "SIMULATED",
        0,
        now,
        "/portals/rescue",
        "1800-VOL-004",
        "Riverside Jetty",
      ]);

      await db.run(insertResource, [
        "s1",
        "City Relief Shelter A",
        "shelter",
        28.618,
        77.215,
        JSON.stringify(["shelter", "food_water", "medical"]),
        JSON.stringify(["wheelchair_accessible", "emergency_power", "beds"]),
        "Capacity: 200 (120 occupied, 80 available)",
        "SIMULATED",
        1,
        now,
        "/portals/shelters",
        "011-2338-0011",
        "Community Hall, Sector 5",
      ]);

      await db.run(insertResource, [
        "s2",
        "School Emergency Camp",
        "shelter",
        28.64,
        77.2,
        JSON.stringify(["shelter", "food_water"]),
        JSON.stringify(["emergency_power", "beds"]),
        "Capacity: 150 (50 occupied, 100 available) - Stairs only",
        "SIMULATED",
        1,
        now,
        "/portals/shelters",
        "011-2338-0022",
        "Govt Senior School, Block C",
      ]);

      await db.run(insertResource, [
        "s3",
        "Riverside Relief Point",
        "shelter",
        28.61,
        77.235,
        JSON.stringify(["shelter", "food_water", "transport"]),
        JSON.stringify(["wheelchair_accessible", "beds", "kitchen"]),
        "Capacity: 100 (30 occupied, 70 available)",
        "SIMULATED",
        0,
        now,
        "/portals/shelters",
        "011-2338-0033",
        "Youth Centre, River Road",
      ]);

      await db.run(insertResource, [
        "s4",
        "Elevated Ground Camp",
        "shelter",
        28.65,
        77.18,
        JSON.stringify(["shelter", "food_water"]),
        JSON.stringify(["basic_cots"]),
        "Capacity: 80 (10 occupied, 70 available) - No ramp",
        "SIMULATED",
        0,
        now,
        "/portals/shelters",
        "011-2338-0044",
        "High School Grounds, North Zone",
      ]);

      await db.run(insertResource, [
        "h1",
        "City General Hospital",
        "hospital",
        28.625,
        77.21,
        JSON.stringify(["medical", "emergency", "surgery", "icu", "trauma"]),
        JSON.stringify(["wheelchair_accessible", "ambulance_bay", "24hr_triage"]),
        "24/7 Emergency & Trauma Center (15 ICU beds open)",
        "SIMULATED",
        1,
        now,
        "/portals/hospitals",
        "011-4000-0100",
        "10 Medical Drive, Central",
      ]);

      await db.run(insertResource, [
        "h2",
        "District Community Clinic",
        "hospital",
        28.635,
        77.225,
        JSON.stringify(["medical", "first_aid", "pharmacy"]),
        JSON.stringify(["wheelchair_accessible", "basic_lab"]),
        "Open 8:00 AM - 10:00 PM (Emergency First Aid)",
        "SIMULATED",
        0,
        now,
        "/portals/hospitals",
        "011-4000-0200",
        "45 Health Street, Sector 12",
      ]);
    }

    // 2. Seed Medical Profile
    const profileCount = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM medical_profiles");
    if (!profileCount || Number(profileCount.c) === 0) {
      await db.run(
        `INSERT INTO medical_profiles (id, name, dob, blood_type, allergies, conditions, medications, emergency_contact_name, emergency_contact_phone, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          "mp1",
          "Demo Patient (Elderly Family Member)",
          "1950-05-12",
          "B+",
          "Penicillin, Sulfa drugs",
          "Type 2 Diabetes, Severe Osteoarthritis (cannot walk/non-ambulatory), Hypertension",
          "Insulin Glargine 20u qPM, Metformin 500mg, Lisinopril 10mg",
          "Suresh Sharma (Son)",
          "+91-98765-43210",
          now,
        ]
      );
    }

    // 3. Seed NGOs
    const ngos = [
      { id: "NGO1", name: "Rapid Flood Response NGO1", worker_name: "Aarav Mehta", region: "Central Flood Zone" },
      { id: "NGO2", name: "Riverine Relief Force NGO2", worker_name: "Priya Nair", region: "East Bank Sector" },
      { id: "NGO3", name: "Metro Civil Aid NGO3", worker_name: "Rohan Verma", region: "North Highway Zone" },
    ];
    for (const ngo of ngos) {
      await db.run(
        `INSERT INTO ngos (id, name, worker_name, region) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, worker_name=excluded.worker_name, region=excluded.region`,
        [ngo.id, ngo.name, ngo.worker_name, ngo.region]
      );
    }

    // 4. Seed Role Users (Citizen, NGO1..3, District)
    const userSpecs = [
      {
        id: "u-citizen1",
        username: "citizen1",
        role: "citizen",
        ngoId: null,
        displayName: "Demo Citizen Reporter",
        envKey: "SEED_CITIZEN_PASSWORD",
      },
      {
        id: "u-ngo1",
        username: "ngo1",
        role: "ngo",
        ngoId: "NGO1",
        displayName: "Rapid Flood Response NGO1 (Aarav Mehta)",
        envKey: "SEED_NGO1_PASSWORD",
      },
      {
        id: "u-ngo2",
        username: "ngo2",
        role: "ngo",
        ngoId: "NGO2",
        displayName: "Riverine Relief Force NGO2 (Priya Nair)",
        envKey: "SEED_NGO2_PASSWORD",
      },
      {
        id: "u-ngo3",
        username: "ngo3",
        role: "ngo",
        ngoId: "NGO3",
        displayName: "Metro Civil Aid NGO3 (Rohan Verma)",
        envKey: "SEED_NGO3_PASSWORD",
      },
      {
        id: "u-district1",
        username: "district1",
        role: "district",
        ngoId: null,
        displayName: "District Emergency Operations Commander",
        envKey: "SEED_DISTRICT_PASSWORD",
      },
    ];

    const printedCredentials: string[] = [];

    for (const spec of userSpecs) {
      const existing = await db.get<{ id: string }>("SELECT id FROM users WHERE username = ?", [spec.username]);
      const envPass = process.env[spec.envKey]?.trim();
      if (!existing) {
        const plain = envPass || generateRandomSecret(12);
        await db.run(
          `INSERT INTO users (id, username, password_hash, role, ngo_id, display_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [spec.id, spec.username, hashPassword(plain), spec.role, spec.ngoId, spec.displayName, now]
        );
        if (!envPass || options?.forcePrint) {
          printedCredentials.push(`  [${spec.role.toUpperCase()}] username=${spec.username} password=${plain}`);
        }
      } else if (envPass) {
        // Keep password synchronized with configured env password
        await db.run("UPDATE users SET password_hash = ?, display_name = ? WHERE username = ?", [
          hashPassword(envPass),
          spec.displayName,
          spec.username,
        ]);
      }
    }

    // 5. Seed Raspberry Pi Hardware Device for NGO1 (hash stored only)
    const devTokenEnv = process.env.DEVICE_TOKEN_NGO1?.trim();
    const existingDevice = await db.get<{ id: string }>("SELECT id FROM devices WHERE id = ?", ["dev-ngo1-pi"]);
    if (!existingDevice) {
      const tokenPlain = devTokenEnv || `pi_ngo1_${generateRandomSecret(20)}`;
      await db.run(
        `INSERT INTO devices (id, ngo_id, token_hash, last_seen_at) VALUES (?, ?, ?, ?)`,
        ["dev-ngo1-pi", "NGO1", hashToken(tokenPlain), null]
      );
      if (!devTokenEnv || options?.forcePrint) {
        printedCredentials.push(`  [DEVICE NGO1] id=dev-ngo1-pi DEVICE_TOKEN=${tokenPlain}`);
      }
    } else if (devTokenEnv) {
      await db.run("UPDATE devices SET token_hash = ? WHERE id = ?", [hashToken(devTokenEnv), "dev-ngo1-pi"]);
    }

    if (printedCredentials.length > 0) {
      console.log("[RESQNET SEED] Created credentials (store safely; passwords not stored in client code):");
      for (const line of printedCredentials) {
        console.log(line);
      }
    }

    globalForSeed.__resqnetSeeded = true;
  };

  globalForSeed.__resqnetSeedPromise = run();
  try {
    await globalForSeed.__resqnetSeedPromise;
  } finally {
    globalForSeed.__resqnetSeedPromise = undefined;
  }
}
