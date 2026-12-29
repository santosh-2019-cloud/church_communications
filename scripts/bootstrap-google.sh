#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-church-communications}"
REGION="${GOOGLE_CLOUD_REGION:-us-central1}"
SERVICE_ACCOUNT="church-portal@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com gmail.googleapis.com sheets.googleapis.com firestore.googleapis.com secretmanager.googleapis.com iamcredentials.googleapis.com --project="$PROJECT_ID" --quiet

if ! gcloud iam service-accounts describe "$SERVICE_ACCOUNT" --project="$PROJECT_ID" --quiet >/dev/null 2>&1; then
  gcloud iam service-accounts create church-portal --display-name="Church communications portal" --project="$PROJECT_ID" --quiet
fi

gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$SERVICE_ACCOUNT" --role=roles/datastore.user --condition=None --quiet >/dev/null

if ! gcloud firestore databases describe --database='(default)' --project="$PROJECT_ID" --quiet >/dev/null 2>&1; then
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native --project="$PROJECT_ID" --quiet
fi

if ! gcloud artifacts repositories describe church-apps --location="$REGION" --project="$PROJECT_ID" --quiet >/dev/null 2>&1; then
  gcloud artifacts repositories create church-apps --repository-format=docker --location="$REGION" --description="Church communications containers" --project="$PROJECT_ID" --quiet
fi

for SECRET in portal-session-key google-oauth-client-secret gmail-sender-credentials; do
  if ! gcloud secrets describe "$SECRET" --project="$PROJECT_ID" --quiet >/dev/null 2>&1; then
    gcloud secrets create "$SECRET" --replication-policy=automatic --project="$PROJECT_ID" --quiet
  fi
  gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:$SERVICE_ACCOUNT" --role=roles/secretmanager.secretAccessor --project="$PROJECT_ID" --quiet >/dev/null
done

gcloud secrets add-iam-policy-binding gmail-sender-credentials --member="serviceAccount:$SERVICE_ACCOUNT" --role=roles/secretmanager.secretVersionAdder --project="$PROJECT_ID" --quiet >/dev/null

ENABLED_VERSION="$(gcloud secrets versions list portal-session-key --filter='state=ENABLED' --limit=1 --format='value(name)' --project="$PROJECT_ID")"
if [[ -z "$ENABLED_VERSION" ]]; then
  node --input-type=module -e 'import { randomBytes } from "node:crypto"; process.stdout.write(randomBytes(32).toString("base64url"));' | gcloud secrets versions add portal-session-key --data-file=- --project="$PROJECT_ID" --quiet
fi

printf '\nGoogle foundation ready for project %s in %s.\n' "$PROJECT_ID" "$REGION"
printf 'OAuth client setup and a google-oauth-client-secret version are still required.\n'
printf 'No application has been deployed. No email has been sent.\n'