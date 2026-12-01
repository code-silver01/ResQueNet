#!/usr/bin/env python3
"""
RESQNET Raspberry Pi 4 Local ML Inference Engine
================================================
Loads the six pre-trained scikit-learn / joblib model artifacts once at startup
and executes:
  1. Emergency severity prediction (`severity_predictor.pkl`) — advisory only
  2. Statistical anomaly detection (`anomaly_detector.pkl`, `anomaly_features.pkl`)
     kept strictly separate from deterministic field validation checks
  3. Duplicate emergency detection (`duplicate_detector.pkl`,
     `duplicate_vectorizer.pkl`, `duplicate_config.pkl`)

Runs exclusively on the Raspberry Pi 4 (never on the website host).
No pandas required — uses numpy + scikit-learn + stdlib only so it stays fast
and lightweight on Raspberry Pi OS.
"""

from __future__ import annotations

import difflib
import json
import logging
import math
import os
import re
import sys
import warnings
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np

logger = logging.getLogger("resqnet.pi.ml_engine")

SEVERITY_NUMERIC_FEATURES = [
    "people_affected",
    "injured",
    "trapped",
    "fire_spreading",
    "water_level",
    "structural_damage",
    "unconscious",
    "vehicles_involved",
]

DEFAULT_ANOMALY_FEATURES = [
    "people_affected",
    "injured",
    "trapped",
    "water_level",
    "structural_damage",
    "fire_spreading",
    "unconscious",
    "vehicles_involved",
]

DEFAULT_DUPLICATE_FEATURES = [
    "cosine_similarity",
    "fuzzy_similarity",
    "same_location",
    "same_type",
    "time_difference",
]

VALID_INCIDENT_TYPES = {"accident", "collapse", "fire", "flood", "medical"}


def _install_sklearn_pickle_shims() -> None:
    """
    Compatibility shim for artifacts serialized with scikit-learn 1.6.x when
    unpickled under newer scikit-learn 1.8+/1.9+ on Raspberry Pi / local Python.
    """
    try:
        import sklearn.compose._column_transformer as ct  # type: ignore

        if not hasattr(ct, "_RemainderColsList"):
            class _RemainderColsList(list):
                pass

            ct._RemainderColsList = _RemainderColsList  # type: ignore[attr-defined]
    except Exception as exc:
        logger.debug("Optional sklearn _RemainderColsList shim skipped: %s", exc)


def _to_optional_number(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        if isinstance(val, bool):
            return 1.0 if val else 0.0
        return None
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return None
        return float(val)
    if isinstance(val, str):
        s = val.strip().lower()
        if s == "" or s in {"null", "none", "unknown", "n/a", "na"}:
            return None
        if s in {"true", "yes"}:
            return 1.0
        if s in {"false", "no"}:
            return 0.0
        try:
            num = float(s)
            if math.isnan(num) or math.isinf(num):
                return None
            return num
        except ValueError:
            return None
    return None


def _to_optional_flag(val: Any) -> Optional[int]:
    num = _to_optional_number(val)
    if num is None:
        return None
    return 1 if num >= 1 else 0


def _first_present(data: Dict[str, Any], *keys: str) -> Any:
    for key in keys:
        if key in data and data[key] is not None and data[key] != "":
            return data[key]
    return None


def _parse_iso_dt(value: Any) -> Optional[datetime]:
    if not value or not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _normalize_text(value: Any) -> str:
    if not value or not isinstance(value, str):
        return ""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", value.lower())).strip()


def _compose_incident_text(incident: Dict[str, Any]) -> str:
    parts = [
        str(incident.get("incident_type") or ""),
        str(incident.get("location_text") or ""),
        str(incident.get("injuries_text") or ""),
        str(incident.get("hazards") or ""),
        str(incident.get("raw_text") or ""),
    ]
    joined = " ".join(p.strip() for p in parts if p and p.strip())
    return joined.strip()


def _parse_structured_features(incident: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    """
    Extracts known structured ML features without inventing or coercing missing
    optional inputs into `0` inside validation logic. Returns `(parsed, unavailable)`.
    """
    unavailable: List[str] = []

    raw_type = incident.get("incident_type")
    incident_type: Optional[str] = None
    if isinstance(raw_type, str) and raw_type.strip():
        incident_type = raw_type.strip().lower()
    else:
        unavailable.append("incident_type")

    people_affected = _to_optional_number(_first_present(incident, "people_affected", "people_count"))
    if people_affected is None:
        unavailable.append("people_affected")

    injured = _to_optional_number(_first_present(incident, "injured", "injured_count"))
    if injured is None:
        unavailable.append("injured")

    trapped = _to_optional_number(_first_present(incident, "trapped", "trapped_count"))
    if trapped is None:
        unavailable.append("trapped")

    fire_spreading = _to_optional_flag(incident.get("fire_spreading"))
    if fire_spreading is None:
        unavailable.append("fire_spreading")

    water_level = _to_optional_number(incident.get("water_level"))
    if water_level is None:
        unavailable.append("water_level")

    structural_damage = _to_optional_flag(incident.get("structural_damage"))
    if structural_damage is None:
        unavailable.append("structural_damage")

    unconscious = _to_optional_flag(incident.get("unconscious"))
    if unconscious is None:
        unavailable.append("unconscious")

    vehicles_involved = _to_optional_number(incident.get("vehicles_involved"))
    if vehicles_involved is None:
        unavailable.append("vehicles_involved")

    return (
        {
            "incident_type": incident_type,
            "people_affected": people_affected,
            "injured": injured,
            "trapped": trapped,
            "fire_spreading": fire_spreading,
            "water_level": water_level,
            "structural_damage": structural_damage,
            "unconscious": unconscious,
            "vehicles_involved": vehicles_involved,
        },
        unavailable,
    )


def run_deterministic_validation(features: Dict[str, Any]) -> List[Dict[str, str]]:
    """
    Runs all 8 deterministic consistency/sanity checks strictly on explicitly
    supplied fields. Unknown (`None`) inputs are never fabricated as 0 here.
    """
    warnings_list: List[Dict[str, str]] = []
    people = features.get("people_affected")
    injured = features.get("injured")
    trapped = features.get("trapped")
    water_level = features.get("water_level")
    vehicles = features.get("vehicles_involved")
    unconscious = features.get("unconscious")

    if people is not None and people < 0:
        warnings_list.append(
            {
                "code": "NEGATIVE_PEOPLE_COUNT",
                "field": "people_affected",
                "severity": "warning",
                "message": f"People affected count is negative ({people:g}). Verify survivor headcount.",
            }
        )

    if injured is not None and injured < 0:
        warnings_list.append(
            {
                "code": "NEGATIVE_INJURED_COUNT",
                "field": "injured",
                "severity": "warning",
                "message": f"Injured count is negative ({injured:g}). Verify triage numbers.",
            }
        )

    if trapped is not None and trapped < 0:
        warnings_list.append(
            {
                "code": "NEGATIVE_TRAPPED_COUNT",
                "field": "trapped",
                "severity": "warning",
                "message": f"Trapped count is negative ({trapped:g}). Verify rescue count.",
            }
        )

    if trapped is not None and people is not None and people >= 0 and trapped > people:
        warnings_list.append(
            {
                "code": "TRAPPED_EXCEEDS_PEOPLE",
                "field": "trapped",
                "severity": "warning",
                "message": (
                    f"Trapped count ({trapped:g}) exceeds reported people affected ({people:g}). "
                    "Confirm total survivor count."
                ),
            }
        )

    if injured is not None and people is not None and people >= 0 and injured > people:
        warnings_list.append(
            {
                "code": "INJURED_EXCEEDS_PEOPLE",
                "field": "injured",
                "severity": "warning",
                "message": (
                    f"Injured count ({injured:g}) exceeds reported people affected ({people:g}). "
                    "Confirm casualty details."
                ),
            }
        )

    if water_level is not None and (water_level < 0 or water_level > 4):
        warnings_list.append(
            {
                "code": "INVALID_WATER_LEVEL",
                "field": "water_level",
                "severity": "warning",
                "message": f"Water level ({water_level:g}) is outside the valid 0-4 flood scale.",
            }
        )

    if vehicles is not None and vehicles < 0:
        warnings_list.append(
            {
                "code": "NEGATIVE_VEHICLE_COUNT",
                "field": "vehicles_involved",
                "severity": "warning",
                "message": f"Vehicles involved count is negative ({vehicles:g}). Verify road/crash details.",
            }
        )

    if unconscious == 1 and injured is not None and injured == 0:
        warnings_list.append(
            {
                "code": "UNCONSCIOUS_WITH_ZERO_INJURIES",
                "field": "unconscious",
                "severity": "verify",
                "message": (
                    "Unconscious survivor reported alongside 0 recorded injuries. "
                    "Flagged for immediate responder medical verification."
                ),
            }
        )

    return warnings_list


class ResqnetPiMlEngine:
    """Loads all 6 RESQNET ML artifacts once and executes local inference on Raspberry Pi."""

    def __init__(self, models_dir: str | Path):
        self.models_dir = Path(models_dir).resolve()
        if not self.models_dir.exists():
            raise FileNotFoundError(f"ML models directory not found: {self.models_dir}")

        _install_sklearn_pickle_shims()

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            self.severity_pipeline = joblib.load(self.models_dir / "severity_predictor.pkl")
            self.anomaly_detector = joblib.load(self.models_dir / "anomaly_detector.pkl")
            self.anomaly_features = list(
                joblib.load(self.models_dir / "anomaly_features.pkl") or DEFAULT_ANOMALY_FEATURES
            )
            self.duplicate_detector = joblib.load(self.models_dir / "duplicate_detector.pkl")
            self.duplicate_vectorizer = joblib.load(self.models_dir / "duplicate_vectorizer.pkl")
            self.duplicate_config = joblib.load(self.models_dir / "duplicate_config.pkl") or {}

        self.duplicate_threshold = float(self.duplicate_config.get("threshold", 0.3))
        self.duplicate_feature_names = list(
            self.duplicate_config.get("features", DEFAULT_DUPLICATE_FEATURES)
        )

        # Inspect severity pipeline components for fast numpy inference without pandas
        named_steps = getattr(self.severity_pipeline, "named_steps", {})
        self._severity_preprocessor = named_steps.get("preprocessor")
        self._severity_classifier = named_steps.get("classifier") or self.severity_pipeline

        logger.info(
            "Loaded all 6 ML artifacts once from %s (dup_threshold=%.2f, anomaly_features=%d)",
            self.models_dir,
            self.duplicate_threshold,
            len(self.anomaly_features),
        )

    def _transform_severity_features(self, parsed: Dict[str, Any]) -> np.ndarray:
        inc_type = parsed["incident_type"] or "flood"
        if inc_type not in VALID_INCIDENT_TYPES:
            # OneHotEncoder was fit with handle_unknown='ignore', so unknown strings safely become all-zeros
            pass

        numeric_vals = [
            float(parsed[col]) if parsed[col] is not None else 0.0 for col in SEVERITY_NUMERIC_FEATURES
        ]

        if self._severity_preprocessor is not None and hasattr(self._severity_preprocessor, "named_transformers_"):
            named = self._severity_preprocessor.named_transformers_
            ohe = named.get("category") or named.get("cat")
            if ohe is None:
                for transformer in named.values():
                    if hasattr(transformer, "categories_"):
                        ohe = transformer
                        break
            if ohe is not None:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore")
                    cat_vec = ohe.transform(np.array([[inc_type]], dtype=object))
                if hasattr(cat_vec, "toarray"):
                    cat_vec = cat_vec.toarray()
                num_vec = np.array([numeric_vals], dtype=float)
                return np.hstack([cat_vec, num_vec])

        raise RuntimeError("Severity pipeline preprocessor is missing categorical OneHotEncoder")

    def _predict_severity(self, parsed: Dict[str, Any], unavailable: List[str]) -> Dict[str, Any]:
        X = self._transform_severity_features(parsed)
        clf = self._severity_classifier

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            raw_pred = clf.predict(X)[0]
            predicted_label = str(raw_pred)

            probabilities: Optional[Dict[str, float]] = None
            confidence: Optional[float] = None
            if hasattr(clf, "predict_proba"):
                probs = clf.predict_proba(X)[0]
                classes = [str(c) for c in getattr(clf, "classes_", [])]
                if classes and len(classes) == len(probs):
                    probabilities = {cls: round(float(p), 4) for cls, p in zip(classes, probs)}
                    confidence = round(float(max(probs)), 4)

        missing_note = (
            f" Note: unavailable fields ({', '.join(unavailable)}) used neutral model padding (0)."
            if unavailable
            else ""
        )
        conf_pct = f" ({confidence * 100:.1f}% confidence)" if confidence is not None else ""
        assessment = (
            f"Advisory ML triage classifies this incident as {predicted_label}{conf_pct} "
            f"based on structured severity features. Does not override deterministic computePriority().{missing_note}"
        )

        return {
            "predicted_severity": predicted_label,
            "confidence": confidence,
            "probabilities": probabilities,
            "assessment": assessment,
        }

    def _predict_statistical_anomaly(
        self, parsed: Dict[str, Any], unavailable: List[str]
    ) -> Dict[str, Any]:
        vec = [float(parsed[col]) if parsed[col] is not None else 0.0 for col in self.anomaly_features]
        X = np.array([vec], dtype=float)

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            pred = int(self.anomaly_detector.predict(X)[0])
            score: Optional[float] = None
            if hasattr(self.anomaly_detector, "decision_function"):
                score = round(float(self.anomaly_detector.decision_function(X)[0]), 4)

        is_anomaly = pred == -1
        missing_note = (
            f" Unreported inputs ({', '.join(unavailable)}) used 0 placeholder for Isolation Forest vector."
            if unavailable
            else ""
        )
        if is_anomaly:
            explanation = (
                f"Isolation Forest flagged this combination as statistically unusual (score {score}). "
                f"Review manually; prototype anomaly recall/precision on held-out synthetic data is 46%.{missing_note}"
            )
        else:
            explanation = (
                f"Isolation Forest found feature distribution within normal historical bounds "
                f"(score {score}).{missing_note}"
            )

        return {
            "is_statistical_anomaly": is_anomaly,
            "anomaly_score": score,
            "explanation": explanation,
        }

    def _detect_duplicates(
        self, incident: Dict[str, Any], existing_incidents: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        if not existing_incidents:
            return {
                "has_duplicate": False,
                "threshold": self.duplicate_threshold,
                "top_match": None,
                "matches": [],
                "candidates_checked": 0,
            }

        target_text = _compose_incident_text(incident)
        target_norm_loc = _normalize_text(incident.get("location_text"))
        target_type = str(incident.get("incident_type") or "").strip().lower()
        target_dt = _parse_iso_dt(incident.get("created_at"))
        target_lat = _to_optional_number(incident.get("lat"))
        target_lng = _to_optional_number(incident.get("lng"))

        candidate_texts = [_compose_incident_text(cand) for cand in existing_incidents]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            tfidf_matrix = self.duplicate_vectorizer.transform([target_text, *candidate_texts])

        target_vec = tfidf_matrix[0].toarray().ravel()
        target_norm = float(np.linalg.norm(target_vec))

        matches: List[Dict[str, Any]] = []
        feature_rows: List[List[float]] = []

        for idx, cand in enumerate(existing_incidents):
            cand_vec = tfidf_matrix[idx + 1].toarray().ravel()
            cand_norm = float(np.linalg.norm(cand_vec))
            if target_norm > 0.0 and cand_norm > 0.0:
                cosine_sim = float(np.dot(target_vec, cand_vec) / (target_norm * cand_norm))
            else:
                cosine_sim = 0.0

            cand_text = candidate_texts[idx]
            fuzzy_sim = (
                difflib.SequenceMatcher(None, _normalize_text(target_text), _normalize_text(cand_text)).ratio()
                if target_text and cand_text
                else 0.0
            )

            cand_norm_loc = _normalize_text(cand.get("location_text"))
            same_location = 0
            if target_norm_loc and cand_norm_loc:
                if (
                    target_norm_loc == cand_norm_loc
                    or target_norm_loc in cand_norm_loc
                    or cand_norm_loc in target_norm_loc
                ):
                    same_location = 1
            cand_lat = _to_optional_number(cand.get("lat"))
            cand_lng = _to_optional_number(cand.get("lng"))
            if (
                same_location == 0
                and target_lat is not None
                and target_lng is not None
                and cand_lat is not None
                and cand_lng is not None
            ):
                if _haversine_km(target_lat, target_lng, cand_lat, cand_lng) <= 0.5:
                    same_location = 1

            cand_type = str(cand.get("incident_type") or "").strip().lower()
            same_type = 1 if (target_type and cand_type and target_type == cand_type) else 0

            cand_dt = _parse_iso_dt(cand.get("created_at"))
            if target_dt is not None and cand_dt is not None:
                time_diff_min = abs((target_dt - cand_dt).total_seconds()) / 60.0
            else:
                time_diff_min = 60.0

            feature_lookup = {
                "cosine_similarity": cosine_sim,
                "fuzzy_similarity": fuzzy_sim,
                "same_location": float(same_location),
                "same_type": float(same_type),
                "time_difference": time_diff_min,
            }
            feature_rows.append([feature_lookup[name] for name in self.duplicate_feature_names])

            matches.append(
                {
                    "incident_id": str(cand.get("id") or ""),
                    "location_text": str(cand.get("location_text") or ""),
                    "incident_type": str(cand.get("incident_type") or ""),
                    "created_at": str(cand.get("created_at") or ""),
                    "is_duplicate": False,
                    "duplicate_probability": 0.0,
                    "prediction": 0,
                    "features": {
                        "cosine_similarity": round(cosine_sim, 4),
                        "fuzzy_similarity": round(fuzzy_sim, 4),
                        "same_location": same_location,
                        "same_type": same_type,
                        "time_difference_min": round(time_diff_min, 2),
                    },
                }
            )

        X_dup = np.array(feature_rows, dtype=float)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            if hasattr(self.duplicate_detector, "predict_proba"):
                probs = self.duplicate_detector.predict_proba(X_dup)
                classes = list(getattr(self.duplicate_detector, "classes_", [0, 1]))
                pos_idx = classes.index(1) if 1 in classes else len(classes) - 1
                dup_probs = [float(row[pos_idx]) for row in probs]
            else:
                preds = self.duplicate_detector.predict(X_dup)
                dup_probs = [1.0 if int(p) == 1 else 0.0 for p in preds]

        for match, prob in zip(matches, dup_probs):
            is_dup = prob >= self.duplicate_threshold
            match["duplicate_probability"] = round(prob, 4)
            match["is_duplicate"] = is_dup
            match["prediction"] = 1 if is_dup else 0

        matches.sort(key=lambda m: m["duplicate_probability"], reverse=True)
        flagged = [m for m in matches if m["is_duplicate"]]
        top_matches = flagged[:5] if flagged else matches[:3]

        return {
            "has_duplicate": len(flagged) > 0,
            "threshold": self.duplicate_threshold,
            "top_match": matches[0] if matches else None,
            "matches": top_matches,
            "candidates_checked": len(existing_incidents),
        }

    def analyze_incident(
        self,
        incident: Dict[str, Any],
        existing_incidents: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        if not isinstance(incident, dict) or not incident:
            raise ValueError("Invalid incident payload: non-empty dict required")

        parsed, unavailable = _parse_structured_features(incident)
        severity = self._predict_severity(parsed, unavailable)
        anomaly_if = self._predict_statistical_anomaly(parsed, unavailable)
        validation_warnings = run_deterministic_validation(parsed)
        duplicates = self._detect_duplicates(incident, existing_incidents or [])

        return {
            "status": "completed",
            "unavailable_features": unavailable,
            "severity": severity,
            "anomaly_isolation_forest": anomaly_if,
            "validation_warnings": validation_warnings,
            "duplicates": duplicates,
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        }


def _main_cli() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
    default_models_dir = os.environ.get(
        "ML_MODELS_DIR",
        str(Path(__file__).resolve().parent.parent / "ml_models"),
    )
    engine = ResqnetPiMlEngine(default_models_dir)

    if "--self-test" in sys.argv:
        sample = {
            "id": "INC-TEST-1",
            "incident_type": "flood",
            "people_count": 4,
            "location_text": "Sector 5 Bridge",
            "injuries_text": "Elderly survivor non-ambulatory",
            "hazards": "Rising water level",
            "raw_text": "Flood water rising fast near Sector 5 Bridge, 4 people stranded",
            "injured": 1,
            "trapped": 1,
            "water_level": 3,
            "fire_spreading": 0,
            "structural_damage": 0,
            "unconscious": 0,
            "vehicles_involved": 0,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        result = engine.analyze_incident(sample, [])
        print(json.dumps(result, indent=2))
        return 0

    raw = sys.stdin.read().strip()
    if not raw:
        print(json.dumps({"status": "failed", "error_message": "No JSON input supplied on stdin"}))
        return 1

    payload = json.loads(raw)
    incident = payload.get("incident", payload)
    existing = payload.get("existing_incidents", [])
    result = engine.analyze_incident(incident, existing)
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(_main_cli())
