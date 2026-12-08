<#
.SYNOPSIS
Deploy PhysioLogic-3D MuJoCo + OSMesa Factory backend (Dockerfile.demo) to Google Cloud Run
via Artifact Registry + Cloud BuildKit, capped for hackathon budgets (scale-to-zero, max 2 instances).

.EXAMPLE
gcloud auth login --account=rhudhresh@valebench.com
.\scripts\deploy_cloud_run.ps1 -ProjectId valebench-prod -Region us-central1
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$ProjectId,
  [string]$Region = "us-central1",
  [string]$ServiceName = "physiologic-3d-factory",
  [string]$RepoName = "physiologic-3d"
)

$ErrorActionPreference = "Stop"

Write-Host "[1/5] Enabling Cloud Run, Cloud Build & Artifact Registry APIs on $ProjectId..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project $ProjectId --quiet

Write-Host "[2/5] Ensuring Artifact Registry Docker repository ($RepoName in $Region)..."
gcloud artifacts repositories describe $RepoName --location $Region --project $ProjectId 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  gcloud artifacts repositories create $RepoName `
    --repository-format=docker `
    --location=$Region `
    --project=$ProjectId `
    --description="PhysioLogic-3D MuJoCo Visual Task Factory images" `
    --quiet
}

$Image = "$Region-docker.pkg.dev/$ProjectId/$RepoName/${ServiceName}:latest"
Write-Host "[3/5] Building Dockerfile.demo with BuildKit -> $Image..."
gcloud builds submit . `
  --project $ProjectId `
  --region $Region `
  --config cloudbuild.demo.yaml `
  --substitutions "_IMAGE=$Image" `
  --quiet

Write-Host "[4/5] Deploying to Cloud Run ($Region · scale-to-zero · max 2 instances · 2 vCPU · 2 GiB)..."
gcloud run deploy $ServiceName `
  --project $ProjectId `
  --region $Region `
  --image $Image `
  --platform managed `
  --allow-unauthenticated `
  --port 8080 `
  --cpu 2 `
  --memory 2Gi `
  --concurrency 4 `
  --timeout 90 `
  --min-instances 0 `
  --max-instances 2 `
  --quiet

$Url = (gcloud run services describe $ServiceName --project $ProjectId --region $Region --format "value(status.url)").Trim()
Write-Host "[5/5] Verifying live Cloud Run /health endpoint..."
$Health = Invoke-RestMethod "$Url/health"
Write-Host "Health response: $($Health | ConvertTo-Json -Compress)"
Write-Host ""
Write-Host "========================================================================"
Write-Host "Cloud Run MuJoCo Factory LIVE:  $Url"
Write-Host "Connected Vercel IDE Demo Link: https://physiologic-3d.vercel.app/?api=$Url"
Write-Host "========================================================================"
