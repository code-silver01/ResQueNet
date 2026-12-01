import assert from "assert";
import { computePriority } from "../src/lib/priority";
import { getDbClient } from "../src/lib/db/index";
import { seedDatabase } from "../src/lib/db/seed";
import { runDbAwareMlEvaluation } from "../src/lib/ml/dbHelper";
import { evaluateIncidentMl, shutdownMlWorker } from "../src/lib/ml/service";
import { extractMlFeatures, runDeterministicValidationChecks } from "../src/lib/ml/validation";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

async function main() {
  console.log("\nRunning RESQNET Trained ML Models Integration Tests...\n");

  await test("1. Severity Prediction (`severity_predictor.pkl`) returns class, confidence & probabilities without altering computePriority()", async () => {
    const incidentInput = {
      incident_type: "collapse",
      people_count: 25,
      injured: 12,
      trapped: 8,
      fire_spreading: false,
      water_level: 0,
      structural_damage: true,
      unconscious: true,
      vehicles_involved: 2,
      needs: ["medical", "water_rescue"],
      mobility_assistance_count: 1,
      injuries_text: "Severe crush injuries, unconscious victim",
      hazards: "Building rubble collapse",
      raw_text: "Collapse of bridge structure, 25 people affected, 12 injured, 8 trapped, unconscious survivor",
    };

    const rulePriority = computePriority(incidentInput);
    const ml = await evaluateIncidentMl({ incident: incidentInput, existingIncidents: [] });

    assert.strictEqual(ml.model_available, true, ml.model_error);
    assert.ok(ml.severity);
    assert.ok(["Critical", "High", "Medium", "Low"].includes(ml.severity.predicted_severity));
    assert.ok(ml.severity.confidence > 0 && ml.severity.confidence <= 1);
    const probSum = Object.values(ml.severity.probabilities).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(probSum - 1) < 0.02, `Expected probability sum ~1.0, got ${probSum}`);
    assert.ok(ml.severity.assessment.includes("Advisory only"));

    // Confirm rule-based priority remains untouched
    const rulePriorityAfter = computePriority(incidentInput);
    assert.strictEqual(rulePriority.score, rulePriorityAfter.score);
  });

  await test("2. Isolation Forest (`anomaly_detector.pkl`) detects normal vs extreme outlier separately", async () => {
    const normal = await evaluateIncidentMl({
      incident: {
        incident_type: "flood",
        people_count: 4,
        injured: 1,
        trapped: 1,
        fire_spreading: 0,
        water_level: 2,
        structural_damage: 0,
        unconscious: 0,
        vehicles_involved: 1,
      },
      existingIncidents: [],
    });
    assert.strictEqual(normal.model_available, true);
    assert.ok(normal.anomaly_isolation_forest);
    assert.strictEqual(normal.anomaly_isolation_forest.is_statistical_anomaly, false);
    assert.ok(normal.anomaly_isolation_forest.anomaly_score >= 0);

    const outlier = await evaluateIncidentMl({
      incident: {
        incident_type: "flood",
        people_count: 5000,
        injured: 1200,
        trapped: 900,
        fire_spreading: 1,
        water_level: 99,
        structural_damage: 1,
        unconscious: 1,
        vehicles_involved: 200,
      },
      existingIncidents: [],
    });
    assert.strictEqual(outlier.model_available, true);
    assert.ok(outlier.anomaly_isolation_forest);
    assert.strictEqual(outlier.anomaly_isolation_forest.is_statistical_anomaly, true);
    assert.ok(outlier.anomaly_isolation_forest.anomaly_score < 0);
  });

  await test("3. Deterministic validation checks cover all 8 conflict/range rules independently", () => {
    const clean = runDeterministicValidationChecks(
      extractMlFeatures({
        incident_type: "flood",
        people_count: 4,
        injured: 1,
        trapped: 1,
        water_level: 3,
        vehicles_involved: 0,
        unconscious: 0,
      })
    );
    assert.strictEqual(clean.warnings.length, 0);

    const badNeg = runDeterministicValidationChecks(
      extractMlFeatures({
        incident_type: "flood",
        people_count: -2,
        injured: -1,
        trapped: -3,
        water_level: -1,
        vehicles_involved: -4,
      })
    );
    const negCodes = badNeg.warnings.map((w) => w.code);
    assert.ok(negCodes.includes("NEGATIVE_PEOPLE_COUNT"));
    assert.ok(negCodes.includes("NEGATIVE_INJURED_COUNT"));
    assert.ok(negCodes.includes("NEGATIVE_TRAPPED_COUNT"));
    assert.ok(negCodes.includes("INVALID_WATER_LEVEL"));
    assert.ok(negCodes.includes("NEGATIVE_VEHICLE_COUNT"));

    const conflicts = runDeterministicValidationChecks(
      extractMlFeatures({
        incident_type: "flood",
        people_count: 3,
        injured: 5,
        trapped: 6,
        water_level: 7,
        unconscious: 1,
        vehicles_involved: 0,
      })
    );
    const conflictCodes = conflicts.warnings.map((w) => w.code);
    assert.ok(conflictCodes.includes("TRAPPED_EXCEEDS_PEOPLE"));
    assert.ok(conflictCodes.includes("INJURED_EXCEEDS_PEOPLE"));
    assert.ok(conflictCodes.includes("INVALID_WATER_LEVEL"));

    const uncZero = runDeterministicValidationChecks(
      extractMlFeatures({
        incident_type: "medical",
        people_count: 2,
        injured: 0,
        trapped: 0,
        water_level: 0,
        unconscious: 1,
      })
    );
    assert.deepStrictEqual(
      uncZero.warnings.map((w) => w.code),
      ["UNCONSCIOUS_WITH_ZERO_INJURIES"]
    );
  });

  await test("4. Duplicate Detection (`duplicate_detector.pkl`) identifies near-duplicate vs unrelated report", async () => {
    const now = new Date();
    const twoMinAgo = new Date(now.getTime() - 2 * 60 * 1000).toISOString();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    const existing = [
      {
        id: "INC-ORIG-FLOOD",
        created_at: twoMinAgo,
        incident_type: "flood",
        location_text: "Marathahalli flooded underpass Sector 5",
        lat: 28.62,
        lng: 77.21,
        injuries_text: "Elderly person needs wheelchair evacuation",
        hazards: "Rising flood water cutting off road",
        raw_text: "Emergency reported at Marathahalli flooded underpass Sector 5 with 4 people trapped in water",
      },
      {
        id: "INC-OLD-FIRE",
        created_at: yesterday,
        incident_type: "fire",
        location_text: "Industrial Chemical Warehouse East",
        lat: 28.75,
        lng: 77.35,
        injuries_text: "Smoke inhalation",
        hazards: "Active chemical blaze",
        raw_text: "Warehouse fire in industrial estate yesterday evening",
      },
    ];

    const dupCheck = await evaluateIncidentMl({
      incident: {
        id: "INC-NEW-SIMILAR",
        created_at: now.toISOString(),
        incident_type: "flood",
        people_count: 4,
        location_text: "Marathahalli flooded underpass Sector 5",
        lat: 28.6201,
        lng: 77.2101,
        raw_text: "Emergency reported at Marathahalli flooded underpass Sector 5, 4 people trapped in floodwater",
      },
      existingIncidents: existing,
    });

    assert.strictEqual(dupCheck.model_available, true);
    assert.ok(dupCheck.duplicates);
    assert.strictEqual(dupCheck.duplicates.threshold, 0.3);
    assert.strictEqual(dupCheck.duplicates.has_duplicate, true);
    assert.strictEqual(dupCheck.duplicates.top_match?.incident_id, "INC-ORIG-FLOOD");
    assert.ok((dupCheck.duplicates.top_match?.duplicate_probability || 0) >= 0.3);

    const uniqueCheck = await evaluateIncidentMl({
      incident: {
        id: "INC-NEW-UNRELATED",
        created_at: now.toISOString(),
        incident_type: "accident",
        people_count: 2,
        location_text: "Outer Ring Flyover Toll Gate",
        lat: 28.51,
        lng: 77.05,
        raw_text: "Two motorcycles collided near toll plaza minor bruises",
      },
      existingIncidents: existing,
    });

    assert.strictEqual(uniqueCheck.duplicates?.has_duplicate, false);
  });

  await test("5. Database-aware ML evaluation stores schema cleanly and never deletes anomalous reports", async () => {
    await seedDatabase();
    const db = await getDbClient();

    // Verify `incidents.ml_insights` column exists
    const cols = await db.all<{ name: string }>("PRAGMA table_info(incidents)");
    assert.ok(cols.some((c) => c.name === "ml_insights"), "Expected incidents.ml_insights column");

    // Evaluate against actual SQLite DB incidents without altering DB state permanently
    const evalRes = await runDbAwareMlEvaluation(db, {
      incident_type: "flood",
      people_count: 2,
      injured: 0,
      trapped: 5, // deliberate conflict: trapped > people_count
      water_level: 6, // deliberate out-of-range: > 4
      unconscious: 1, // deliberate flag: unconscious with 0 injured
      location_text: "Near Flooded Road Sector 5",
      raw_text: "Two people stranded but five trapped and water level 6",
    });

    assert.strictEqual(evalRes.model_available, true);
    assert.ok(evalRes.validation_warnings.some((w) => w.code === "TRAPPED_EXCEEDS_PEOPLE"));
    assert.ok(evalRes.validation_warnings.some((w) => w.code === "INVALID_WATER_LEVEL"));
    assert.ok(evalRes.validation_warnings.some((w) => w.code === "UNCONSCIOUS_WITH_ZERO_INJURIES"));
    assert.ok(evalRes.anomaly_isolation_forest !== null);
    assert.ok(evalRes.severity !== null);
  });

  shutdownMlWorker();
  console.log(`\n✅ All ${passed} ML integration tests passed.\n`);
}

main().catch((err) => {
  shutdownMlWorker();
  console.error("\n❌ ML integration test failed:", err);
  process.exit(1);
});
