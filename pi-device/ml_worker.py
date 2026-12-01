#!/usr/bin/env python3
"""
RESQNET Raspberry Pi 4 ML Polling Worker
========================================
Polls the RESQNET Next.js backend for queued incident ML jobs, executes all
three pre-trained scikit-learn models locally on the Raspberry Pi 4 via
`ml_engine.py`, and posts results back to the database.

Does NOT touch GPIO hardware or interfere with `resqnet_box.py`.
Can run side-by-side with `resqnet_box.py` under systemd (`resqnet-ml.service`).

Environment variables:
  RESQNET_BASE_URL    Backend origin (e.g. https://resqnet.onrender.com or http://192.168.1.10:3000)
  DEVICE_TOKEN        Bearer device token registered in the RESQNET `devices` table
  ML_MODELS_DIR       Path containing the 6 .pkl files (default: ../ml_models or ./ml_models)
  ML_POLL_INTERVAL    Seconds between empty-queue polls (default: 2.0)
  ML_HTTP_TIMEOUT     HTTP request timeout in seconds (default: 10.0)
"""

from __future__ import annotations

import argparse
import logging
import os
import signal
import sys
import time
from pathlib import Path
from typing import Any, Dict, Optional

import requests

# Ensure sibling imports work regardless of current working directory
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ml_engine import ResqnetPiMlEngine  # noqa: E402

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("resqnet.pi.ml_worker")

DEFAULT_POLL_INTERVAL = 2.0
DEFAULT_HTTP_TIMEOUT = 10.0


def _resolve_default_models_dir() -> Path:
    here = Path(__file__).resolve().parent
    sibling_models = here / "ml_models"
    if sibling_models.exists():
        return sibling_models
    repo_models = here.parent / "ml_models"
    if repo_models.exists():
        return repo_models
    return sibling_models


def _load_dotenv_if_present(env_path: Path) -> None:
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = value
    except Exception as exc:
        logger.warning("Could not parse env file %s: %s", env_path, exc)


class ResqnetPiMlWorker:
    def __init__(
        self,
        base_url: str,
        device_token: str,
        models_dir: Path,
        poll_interval: float = DEFAULT_POLL_INTERVAL,
        http_timeout: float = DEFAULT_HTTP_TIMEOUT,
    ):
        self.base_url = base_url.rstrip("/")
        self.device_token = device_token
        self.poll_interval = max(0.5, poll_interval)
        self.http_timeout = max(2.0, http_timeout)
        self.running = True

        self.session = requests.Session()
        self.session.headers.update(
            {
                "Authorization": f"Bearer {self.device_token}",
                "Content-Type": "application/json",
            }
        )

        # Load all 6 models strictly ONCE at worker startup
        self.engine = ResqnetPiMlEngine(models_dir)

    def stop(self) -> None:
        self.running = False

    def _claim_next_job(self) -> Optional[Dict[str, Any]]:
        url = f"{self.base_url}/api/device/ml/jobs/next"
        resp = self.session.get(url, timeout=self.http_timeout)
        if resp.status_code == 401:
            logger.error("Unauthorized (401) polling %s — check DEVICE_TOKEN.", url)
            return None
        resp.raise_for_status()
        data = resp.json()
        if not data or not data.get("job"):
            return None
        return data

    def _submit_result(self, job_id: str, payload: Dict[str, Any]) -> None:
        url = f"{self.base_url}/api/device/ml/jobs/{job_id}/result"
        resp = self.session.post(url, json=payload, timeout=self.http_timeout)
        if resp.status_code == 401:
            logger.error("Unauthorized (401) posting result to %s — check DEVICE_TOKEN.", url)
            return
        resp.raise_for_status()
        logger.info(
            "Posted ML result for job %s -> backend ack: %s",
            job_id,
            resp.json(),
        )

    def process_one_job(self) -> bool:
        """
        Polls once. If a job is claimed, runs local Pi ML inference and posts
        results back. Returns True if a job was processed, False if idle.
        """
        claimed = self._claim_next_job()
        if not claimed:
            return False

        job = claimed["job"]
        job_id = str(job["id"])
        incident = claimed.get("incident") or {}
        existing_incidents = claimed.get("existing_incidents") or []
        incident_id = str(incident.get("id") or job.get("incident_id") or "unknown")

        logger.info(
            "Claimed ML job %s for incident %s (attempt=%s, comparing against %d prior incidents)",
            job_id,
            incident_id,
            job.get("attempt", 1),
            len(existing_incidents),
        )

        started = time.perf_counter()
        try:
            result_payload = self.engine.analyze_incident(incident, existing_incidents)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            sev = (result_payload.get("severity") or {}).get("predicted_severity")
            logger.info(
                "Analyzed %s locally on Pi in %.1fms (severity=%s, warnings=%d, dup=%s)",
                incident_id,
                elapsed_ms,
                sev,
                len(result_payload.get("validation_warnings") or []),
                bool((result_payload.get("duplicates") or {}).get("has_duplicate")),
            )
            self._submit_result(job_id, result_payload)
        except Exception as exc:
            logger.exception("Pi ML inference failed for job %s (%s): %s", job_id, incident_id, exc)
            try:
                self._submit_result(
                    job_id,
                    {
                        "status": "failed",
                        "error_message": str(exc)[:500],
                    },
                )
            except Exception as post_exc:
                logger.error("Failed to report ML failure for job %s: %s", job_id, post_exc)

        return True

    def run_forever(self) -> None:
        logger.info(
            "RESQNET Raspberry Pi ML worker started (backend=%s, poll=%.1fs)",
            self.base_url,
            self.poll_interval,
        )
        while self.running:
            worked = False
            try:
                worked = self.process_one_job()
            except requests.RequestException as exc:
                logger.warning("Network/backend poll error (retrying in %.1fs): %s", self.poll_interval, exc)
            except Exception as exc:
                logger.exception("Unexpected worker loop error (continuing): %s", exc)

            if not worked and self.running:
                time.sleep(self.poll_interval)


def main() -> int:
    parser = argparse.ArgumentParser(description="RESQNET Raspberry Pi 4 ML Polling Worker")
    parser.add_argument("--once", action="store_true", help="Poll once, process at most one job, and exit.")
    args = parser.parse_args()

    here = Path(__file__).resolve().parent
    _load_dotenv_if_present(here / ".env.ml")
    _load_dotenv_if_present(here / ".env")

    base_url = os.environ.get("RESQNET_BASE_URL", "http://localhost:3000")
    device_token = os.environ.get("DEVICE_TOKEN", "resqnet-pi-box-01-secret-token")
    models_dir = Path(os.environ.get("ML_MODELS_DIR", str(_resolve_default_models_dir())))
    poll_interval = float(os.environ.get("ML_POLL_INTERVAL", str(DEFAULT_POLL_INTERVAL)))
    http_timeout = float(os.environ.get("ML_HTTP_TIMEOUT", str(DEFAULT_HTTP_TIMEOUT)))

    worker = ResqnetPiMlWorker(
        base_url=base_url,
        device_token=device_token,
        models_dir=models_dir,
        poll_interval=poll_interval,
        http_timeout=http_timeout,
    )

    def _handle_signal(signum: int, _frame: Any) -> None:
        logger.info("Received signal %s, shutting down Pi ML worker cleanly...", signum)
        worker.stop()

    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)

    if args.once:
        worked = worker.process_one_job()
        logger.info("Single-pass complete (job_processed=%s).", worked)
        return 0

    worker.run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
