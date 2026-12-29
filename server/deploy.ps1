# Deploy the guestbook API to Cloud Run. Run `gcloud auth login` first.
# Usage: .\deploy.ps1 -Project <gcp-project-id>
param([Parameter(Mandatory)][string]$Project, [string]$Region = 'asia-east1')

function Invoke-Gcloud {
  & gcloud @args --project $Project
  if ($LASTEXITCODE -ne 0) { throw "gcloud failed: $args" }
}

Invoke-Gcloud services enable run.googleapis.com firestore.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

$db = & gcloud firestore databases list --project $Project --format="value(name)"
if ($LASTEXITCODE -ne 0) { throw 'cannot list Firestore databases' }
if (-not ($db -match '/\(default\)$')) {
  Invoke-Gcloud firestore databases create --location=$Region
}

Invoke-Gcloud run deploy amorich-guestbook --source $PSScriptRoot --region $Region `
  --allow-unauthenticated --max-instances 1 --memory 256Mi --quiet
