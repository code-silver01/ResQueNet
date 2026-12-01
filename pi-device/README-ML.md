# RESQNET Raspberry Pi 4 Local ML Inference Worker

All three RESQNET ML capabilities run **exclusively on the Raspberry Pi 4**, completely decoupled from Next.js emergency submission, broadcast, acceptance, escalation, and GPIO button/LED control (`resqnet_box.py`):

1. **Emergency Severity Prediction** (`severity_predictor.pkl`) — advisory triage level + confidence
2. **Statistical Anomaly Detection** (`anomaly_detector.pkl`, `anomaly_features.pkl`) + **Separate Deterministic Field Validation**
3. **Duplicate Emergency Detection** (`duplicate_detector.pkl`, `duplicate_vectorizer.pkl`, `duplicate_config.pkl`)

## Required Artifacts on the Pi

Ensure all six `.pkl` files reside inside `ML_MODELS_DIR` (default `/home/pi/resqnet-box/ml_models`):

- `severity_predictor.pkl`
- `anomaly_detector.pkl`
- `anomaly_features.pkl`
- `duplicate_detector.pkl`
- `duplicate_vectorizer.pkl`
- `duplicate_config.pkl`

## Deployment from Windows

```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-pi-ml.ps1 -PiHost "pi@raspberrypi.local" -BackendUrl "https://your-resqnet-app.onrender.com" -DeviceToken "resqnet-pi-box-01-secret-token"
```

## Raspberry Pi Setup (SSH)

```bash
cd /home/pi/resqnet-box
python3 -m venv .venv-ml
.venv-ml/bin/pip install --upgrade pip
.venv-ml/bin/pip install -r ml-requirements.txt

cp .env.ml.example .env.ml
nano .env.ml

# Self-test loading all 6 models without backend
.venv-ml/bin/python ml_engine.py --self-test

# Single-pass test against live RESQNET backend
.venv-ml/bin/python ml_worker.py --once

# Enable continuous side-by-side systemd service
sudo cp resqnet-ml.service /etc/systemd/system/resqnet-ml.service
sudo systemctl daemon-reload
sudo systemctl enable --now resqnet-ml
sudo journalctl -u resqnet-ml -f
```
