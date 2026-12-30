#!/usr/bin/env bash
set +x
set -euo pipefail

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-church-communications}"
REGION="${GOOGLE_CLOUD_REGION:-us-central1}"
SERVICE="church-portal"
MODE="${1:-}"

if [[ "$MODE" != "" && "$MODE" != "--check" && "$MODE" != "--publish-login" ]]; then
  printf 'Usage: bash scripts/configure-google-oauth.sh [--check|--publish-login]\n' >&2
  exit 2
fi

node --env-file-if-exists=.env.local --input-type=module -e '
  const id = process.env.GOOGLE_CLIENT_ID || "";
  const secret = process.env.GOOGLE_CLIENT_SECRET || "";
  if (!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(id) || !secret.trim()) {
    console.error("Set a valid GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET directly in .env.local or your private environment. Do not send credentials through chat.");
    process.exit(1);
  }
  console.log("OAuth settings are present; no credential values displayed.");
'

if [[ "$MODE" == "--check" ]]; then
  exit 0
fi

CLIENT_ID="$(node --env-file-if-exists=.env.local --input-type=module -e 'process.stdout.write(process.env.GOOGLE_CLIENT_ID);')"
SECRET_VERSION="$(node --env-file-if-exists=.env.local --input-type=module -e 'process.stdout.write(process.env.GOOGLE_CLIENT_SECRET);' | gcloud secrets versions add google-oauth-client-secret --data-file=- --project="$PROJECT_ID" --format='value(name)' --quiet)"
VERSION_ID="${SECRET_VERSION##*/}"
if [[ ! "$VERSION_ID" =~ ^[0-9]+$ ]]; then
  printf 'Could not identify the new OAuth secret version. Deployment unchanged.\n' >&2
  exit 1
fi

gcloud run services update "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --update-env-vars="GOOGLE_CLIENT_ID=$CLIENT_ID" --update-secrets="GOOGLE_CLIENT_SECRET=google-oauth-client-secret:$VERSION_ID" --quiet

SERVICE_URL="$(gcloud run services describe "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --format='value(status.url)')"
IDENTITY_TOKEN="$(gcloud auth print-identity-token)"
curl --silent --show-error --fail --max-time 30 --header "Authorization: Bearer $IDENTITY_TOKEN" "$SERVICE_URL/api/auth/session" | node --input-type=module -e '
  let input=""; for await (const part of process.stdin) input+=part;
  const status=JSON.parse(input);
  if(status.mode!=="google" || status.configured!==true || status.identity!==null) {
    console.error("Cloud authentication readiness check failed. Login remains private."); process.exit(1);
  }
  console.log("Cloud Google configuration is complete; anonymous staff session is denied.");
'
STATUS="$(curl --silent --show-error --max-time 30 --output /dev/null --write-out '%{http_code}' --header "Authorization: Bearer $IDENTITY_TOKEN" "$SERVICE_URL/api/portal")"
unset IDENTITY_TOKEN
if [[ "$STATUS" != "401" ]]; then
  printf 'Protected API returned %s instead of 401. Login remains private.\n' "$STATUS" >&2
  exit 1
fi

if [[ "$MODE" == "--publish-login" ]]; then
  if ! gcloud run services update "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --no-invoker-iam-check --quiet; then
    printf 'OAuth settings were applied, but Cloud Run publication was rejected. Ask an administrator to review the Cloud Run Invoker IAM check policy. Organization policies were not changed.\n' >&2
    exit 1
  fi
  LOGIN_STATUS="$(curl --silent --show-error --max-time 30 --output /dev/null --write-out '%{http_code}' "$SERVICE_URL/login")" || LOGIN_STATUS="000"
  DATA_STATUS="$(curl --silent --show-error --max-time 30 --output /dev/null --write-out '%{http_code}' "$SERVICE_URL/api/portal")" || DATA_STATUS="000"
  if [[ "$LOGIN_STATUS" != "200" || "$DATA_STATUS" != "401" ]]; then
    printf 'Public access check failed (login=%s, protected API=%s). Restoring the Invoker IAM check.\n' "$LOGIN_STATUS" "$DATA_STATUS" >&2
    if ! gcloud run services update "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --invoker-iam-check --quiet; then
      printf 'URGENT: automatic rollback failed. An administrator must restore the Cloud Run Invoker IAM check before proceeding.\n' >&2
    fi
    exit 1
  fi
  printf '\nLogin page is public; member data still requires an approved Google staff session.\n'
else
  printf '\nOAuth settings applied. Existing Cloud Run access settings are unchanged.\n'
fi
printf 'No email has been sent. Complete Google sign-in and mailbox approval in the browser.\n'