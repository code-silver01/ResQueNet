param(
    [Parameter(Mandatory = $true)]
    [string]$PiHost,

    [string]$RemoteDir = "/home/pi/resqnet-box",
    [string]$BackendUrl = "http://localhost:3000",
    [string]$DeviceToken = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ModelsDir = Join-Path $RepoRoot "ml_models"
$PiDeviceDir = Join-Path $RepoRoot "pi-device"

$RequiredModels = @(
    "severity_predictor.pkl",
    "anomaly_detector.pkl",
    "anomaly_features.pkl",
    "duplicate_detector.pkl",
    "duplicate_vectorizer.pkl",
    "duplicate_config.pkl"
)

foreach ($model in $RequiredModels) {
    $modelPath = Join-Path $ModelsDir $model
    if (-not (Test-Path $modelPath)) {
        throw "Missing required model artifact: $modelPath"
    }
}

Write-Host "[RESQNET Pi ML Deploy] Target: ${PiHost}:${RemoteDir}" -ForegroundColor Cyan

# Ensure remote directory structure exists without altering existing resqnet_box.py
ssh $PiHost "mkdir -p '${RemoteDir}/ml_models'"

Write-Host "[1/3] Uploading Pi ML Python worker and configuration..." -ForegroundColor Yellow
scp `
    (Join-Path $PiDeviceDir "ml_engine.py") `
    (Join-Path $PiDeviceDir "ml_worker.py") `
    (Join-Path $PiDeviceDir "ml-requirements.txt") `
    (Join-Path $PiDeviceDir ".env.ml.example") `
    (Join-Path $PiDeviceDir "resqnet-ml.service") `
    (Join-Path $PiDeviceDir "README-ML.md") `
    "${PiHost}:${RemoteDir}/"

Write-Host "[2/3] Uploading all 6 pre-trained .pkl model artifacts..." -ForegroundColor Yellow
$ModelPaths = $RequiredModels | ForEach-Object { Join-Path $ModelsDir $_ }
scp @ModelPaths "${PiHost}:${RemoteDir}/ml_models/"

if ($DeviceToken -ne "") {
    Write-Host "[3/3] Creating .env.ml on Pi (only if missing)..." -ForegroundColor Yellow
    $EnvContent = @"
RESQNET_BASE_URL=$BackendUrl
DEVICE_TOKEN=$DeviceToken
ML_MODELS_DIR=${RemoteDir}/ml_models
ML_POLL_INTERVAL=2.0
ML_HTTP_TIMEOUT=10.0
LOG_LEVEL=INFO
"@
    $TempEnv = [System.IO.Path]::GetTempFileName()
    Set-Content -Path $TempEnv -Value $EnvContent -Encoding UTF8
    scp $TempEnv "${PiHost}:${RemoteDir}/.env.ml.generated"
    Remove-Item $TempEnv -Force
    ssh $PiHost "if [ ! -f '${RemoteDir}/.env.ml' ]; then mv '${RemoteDir}/.env.ml.generated' '${RemoteDir}/.env.ml'; else rm '${RemoteDir}/.env.ml.generated'; echo 'Preserved existing .env.ml'; fi"
} else {
    Write-Host "[3/3] Skipped .env.ml generation (pass -DeviceToken to auto-write when missing)." -ForegroundColor DarkGray
}

Write-Host ""
Write-Host "Deployment files copied! Finish setup on your Raspberry Pi:" -ForegroundColor Green
Write-Host "  ssh $PiHost"
Write-Host "  cd $RemoteDir"
Write-Host "  python3 -m venv .venv-ml && .venv-ml/bin/pip install -r ml-requirements.txt"
Write-Host "  .venv-ml/bin/python ml_engine.py --self-test"
Write-Host "  sudo cp resqnet-ml.service /etc/systemd/system/resqnet-ml.service && sudo systemctl daemon-reload && sudo systemctl enable --now resqnet-ml"
