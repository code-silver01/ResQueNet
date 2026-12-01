export type SeverityLabel = "Critical" | "High" | "Medium" | "Low";
export type MlAnalysisStatus = "pending" | "processing" | "completed" | "failed";

/**
 * Raw structured feature values stored per incident.
 * Unknown or unreported fields remain `null` — never invented or silently defaulted to 0.
 */
export interface IncidentStructuredMlFeatures {
  incident_type: string | null;
  people_affected: number | null;
  injured: number | null;
  trapped: number | null;
  fire_spreading: number | null;
  water_level: number | null;
  structural_damage: number | null;
  unconscious: number | null;
  vehicles_involved: number | null;
}

export interface DeterministicValidationWarning {
  code:
    | "NEGATIVE_PEOPLE_COUNT"
    | "NEGATIVE_INJURED_COUNT"
    | "NEGATIVE_TRAPPED_COUNT"
    | "TRAPPED_EXCEEDS_PEOPLE"
    | "INJURED_EXCEEDS_PEOPLE"
    | "INVALID_WATER_LEVEL"
    | "NEGATIVE_VEHICLE_COUNT"
    | "UNCONSCIOUS_WITH_ZERO_INJURIES";
  field: string;
  severity: "warning" | "verify";
  message: string;
}

export interface DuplicateCandidateMatch {
  incident_id: string;
  location_text: string;
  incident_type: string;
  created_at: string;
  is_duplicate: boolean;
  duplicate_probability: number;
  prediction: number;
  features: {
    cosine_similarity: number;
    fuzzy_similarity: number;
    same_location: number;
    same_type: number;
    time_difference_min: number;
  };
}

export interface DuplicateAnalysisResult {
  has_duplicate: boolean;
  threshold: number;
  top_match: DuplicateCandidateMatch | null;
  matches: DuplicateCandidateMatch[];
  candidates_checked: number;
}

/**
 * Persistent `incident_ml_analysis` view returned to authorized dashboards.
 * Always reflects results computed remotely on the Raspberry Pi 4 (never on website host).
 */
export interface IncidentMlAnalysisRecord {
  incident_id: string;
  analysis_status: MlAnalysisStatus;
  severity_prediction: SeverityLabel | null;
  severity_confidence: number | null;
  severity_probabilities: Record<string, number> | null;
  severity_assessment?: string | null;
  anomaly_detected: boolean | null;
  anomaly_score: number | null;
  anomaly_explanation?: string | null;
  anomaly_warnings: DeterministicValidationWarning[];
  duplicate_candidates: DuplicateAnalysisResult | null;
  unavailable_features: string[];
  device_id: string | null;
  error_message: string | null;
  analyzed_at: string | null;
  updated_at: string;
}
