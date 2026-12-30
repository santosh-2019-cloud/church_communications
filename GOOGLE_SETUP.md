# Google Setup

## Selected Configuration

| Setting         | Value                    |
| --------------- | ------------------------ |
| Project         | `church-communications`  |
| Region          | `us-central1`            |
| Administrator   | `docs@stgregoriosnc.org` |
| Sending mailbox | `docs@stgregoriosnc.org` |
| Church timezone | `America/New_York`       |

The active gcloud project and local non-secret settings now use these values. The CLI's signed-in account does not automatically grant the app access to Gmail or identify the app's administrator.

## Current Cloud Status

Billing is now enabled and verified. APIs, the runtime identity, a Firestore Native database in `us-central1`, the `church-apps` repository, private build-source bucket, and secret containers have been created. A session key was generated directly into Secret Manager without printing its value.

Cloud Build succeeded with a dedicated `church-build` identity. Cloud Run service `church-portal` is deployed with minimum instances 0, maximum instances 2, one CPU, and 512 MiB memory. Its canonical address is **https://church-portal-227522717603.us-central1.run.app**.

OAuth client credentials are now configured through Secret Manager. The login page is public, while anonymous member-data API requests return `401`. The Google sign-in redirect and canonical callback URL have been verified. No local member data or environment files were uploaded, and no mail capability is enabled.

The original publication command failed because organization domain-restricted sharing rejects an `allUsers` IAM binding. With administrator approval, the web service now uses Google's recommended public Cloud Run mode (`--no-invoker-iam-check`) instead. Organization policy was not changed. Exact-address staff Google authentication still protects member data; future workers must remain IAM-private. See [Google's public Cloud Run guidance](https://docs.cloud.google.com/run/docs/authenticating/public).

## OAuth Configuration

A Google OAuth **Web application** client has been created and deployed. The following settings document the configuration and apply when replacing that client. Use the [Google Auth Platform](https://console.cloud.google.com/auth/overview?project=church-communications); do not substitute an IAP OAuth client or a service-account key.

Register these exact authorized redirect URIs:

```text
https://church-portal-227522717603.us-central1.run.app/api/auth/callback
http://127.0.0.1:3000/api/auth/callback
```

Use the first for Cloud Run and the second for local testing. Enter the actual `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` directly into the ignored `.env.local` file or an approved private shell environment. Never paste either credential into chat. Do not replace the cloud session key or copy local mailbox tokens into the deployment.

Check settings without exposing values or changing the deployment:

```sh
bash scripts/configure-google-oauth.sh --check
```

When the Web client, redirect URIs, audience, scopes and Workspace permissions are configured, apply credentials and publish only the login surface:

```sh
bash scripts/configure-google-oauth.sh --publish-login
```

This command streams the client secret into Secret Manager, updates the Cloud Run revision without replacing other environment/secrets, and verifies that the application is configured and the member API returns `401` without a staff session. Only then does it disable the web service's Invoker IAM check, using Google's supported public-service mode. It verifies anonymous login access returns `200` and the member API still returns `401`; if either check fails, it attempts to restore the Invoker IAM check. Organization policies are not changed. If provider policy rejects publication, request an administrator review rather than weakening organization policy. Omit `--publish-login` to update credentials without changing existing access settings. Run from the repository root using an authorized setup identity; the script never prints token or secret values.

Open **https://church-portal-227522717603.us-central1.run.app/login**, sign in as `docs@stgregoriosnc.org`, then select **Settings > Connect Gmail** to approve that mailbox. Use this canonical host consistently, rather than the alternate `a.run.app` service alias, so callback cookies and origins match.

Focused script checks use fake tools and credentials only:

```sh
bash -n scripts/configure-google-oauth.sh
node --test scripts/configure-google-oauth.test.mjs
```

Live Google consent, Gmail approval, Sheet access, application-level Firestore access, and actual email delivery still need verification. Automated OAuth tests use a mocked Google client; complete a real staff pilot before any congregation sends.

## Local Google Login

1. Enable the Gmail and Sheets APIs for this project. Configure the OAuth audience as **Internal** if the project belongs to the church's Workspace organization. If Internal is unavailable, the administrator must resolve organization ownership or configure the appropriate External audience and verification. External testing-mode refresh tokens can expire; do not leave a production mailer in testing mode.
2. Register a Web application OAuth client with this exact redirect URI: `http://127.0.0.1:3000/api/auth/callback`. Use `localhost` only if `APP_URL`, the browser URL, and registered redirect URI all use it consistently. Login and mailbox connection use the same callback.
3. Configure `openid`, `email`, and `https://www.googleapis.com/auth/gmail.send`. The app requests identity only for staff login, and send-only/offline access separately when an administrator connects the mailbox. Approve access under Workspace app controls when required.
4. Enter `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` directly into the ignored `.env.local` file in the editor. Do not paste credentials into chat or commit them. Set `AUTH_SESSION_SECRET` to a cryptographically random 32-byte base64url value generated privately in your terminal or approved secret manager. The value must remain stable across app restarts; changing it invalidates sessions and locally encrypted mailbox credentials.
5. Set `AUTH_MODE=google` in that file. Keep `APP_URL=http://127.0.0.1:3000` for local work. Required non-secret admin, sender, project, region and timezone values are already present.
6. Open `/login`, sign in as the approved administrator, then use **Settings > Connect Gmail**. Select `docs@stgregoriosnc.org` and approve send-only access. A different sender is rejected, even if it is another church account.

Local mode is explicitly for development. It never works on Cloud Run or with `NODE_ENV=production`. In Google mode, every API request requires a valid encrypted session; staff membership and role are checked again on every request. Editors can compose and preview; directory changes, suppression, token settings, and mailbox administration require an admin.

Sessions expire after eight hours. OAuth state, nonce, PKCE verifier, and admin session binding protect the callback. Mailbox refresh tokens are encrypted in the ignored `.data/sender.enc` file locally, and in a Secret Manager version in cloud mode. Tokens are never returned to the browser. Disconnect also attempts Google revocation and warns if Google cannot confirm it. Changing the session key requires mailbox reconnection; old Secret Manager versions need an explicit retention/disable policy before production.

Do not log OAuth callback query strings, authorization codes, or tokens. The deployed project's `_Default` log sink now excludes Cloud Run request logs for this service's `/api/auth/callback` path through the `church-oauth-callback-requests` exclusion. The callback also uses no-referrer responses and emits no token details from the application. Review any future additional/aggregated log sinks, tracing, and external telemetry separately; the default-sink exclusion does not redact those destinations. Configure appropriate retention before using real member data.

## Cloud Foundation

The foundation script has run successfully. For an authorized repeat setup, use:

```sh
bash scripts/bootstrap-google.sh
```

This enables current app APIs, creates a runtime service account, a default Firestore database only if one is absent, a regional Artifact Registry repository, and three Secret Manager containers. A session key is generated directly into Secret Manager if none exists; its value is not printed. The runtime account gets Firestore data access, access to the three specific secrets, and version-add permission only for mailbox credentials. It gets no project-owner or service-account-key permissions.

Review existing Firestore mode/location before running. The script does not migrate or replace an existing database, create a billing account, deploy the app, create recurring jobs, or send messages. It requires an authorized setup identity with API, IAM, Firestore, Artifact Registry, and Secret Manager administration permissions. Usage may incur charges; set billing alerts and a retention policy for logs, artifacts and secrets.

## Cloud Run Container

The Dockerfile builds Next.js standalone output on Node 22 and runs as an unprivileged user. The Docker context excludes local environment files, member data, credentials, tests results, and Git metadata.

The current image was built using `.gcloudignore` and `.dockerignore` exclusions, a private regional source bucket, and a dedicated build account. To rebuild with the same restricted identity:

```sh
gcloud builds submit --project=church-communications --region=us-central1 --config=cloudbuild.yaml --service-account=projects/church-communications/serviceAccounts/church-build@church-communications.iam.gserviceaccount.com --gcs-source-staging-dir=gs://church-communications-build-source-us-central1/source --substitutions=_IMAGE=us-central1-docker.pkg.dev/church-communications/church-apps/portal:setup-20261229
```

The build account has object-view access on its private source bucket, writer access on the `church-apps` repository, and project log-writer permission. It has no deployment or runtime-secret permissions. `.gcloudignore` excludes local environment files, member data, node_modules, Git data and common credential-file formats before upload; `.dockerignore` independently excludes them from Docker. Build and registry costs are not assumed free.

The service is deployed with **no mail capability**, and missing auth configuration fails closed. Its session key is mounted from Secret Manager version 1. Complete the remaining OAuth steps above before sharing it with staff. The app requires these runtime settings:

| Runtime Setting                                    | Source                                      |
| -------------------------------------------------- | ------------------------------------------- |
| `AUTH_MODE=google`                                 | Non-secret environment                      |
| `APP_URL=https://<actual-service-host>`            | Canonical deployed origin                   |
| `GOOGLE_CLOUD_PROJECT=church-communications`       | Non-secret environment                      |
| `GOOGLE_CLOUD_REGION=us-central1`                  | Non-secret environment                      |
| `CHURCH_TIMEZONE=America/New_York`                 | Non-secret environment                      |
| `AUTH_ADMIN_EMAILS=docs@stgregoriosnc.org`         | Non-secret allowlist                        |
| `AUTH_EDITOR_EMAILS`                               | Optional exact-address allowlist            |
| `GOOGLE_SENDER_EMAIL=docs@stgregoriosnc.org`       | Non-secret sender                           |
| `GOOGLE_CLIENT_ID`                                 | OAuth client ID                             |
| `GOOGLE_CLIENT_SECRET`                             | `google-oauth-client-secret` secret version |
| `AUTH_SESSION_SECRET`                              | `portal-session-key` secret version         |
| `STORAGE_DRIVER=firestore`                         | Required in cloud                           |
| `CREDENTIAL_STORE=secret-manager`                  | Required in cloud                           |
| `GOOGLE_SENDER_SECRET_ID=gmail-sender-credentials` | Secret ID, not token value                  |

Run the web service as `church-portal@church-communications.iam.gserviceaccount.com`, use request-based billing, minimum instances 0, and a small maximum instance limit. Public invocation is needed for the login page, OAuth callback, and future unsubscribe endpoint, but all member data/API access is protected in the application. Do not grant public access to future sending workers. Reconnect Gmail separately in the deployed app; do not transfer local token files into the container.

Cloud deployment, OAuth configuration, public login, and anonymous access-denial checks are complete. Actual staff consent and mailbox approval still require a browser session. No scheduler or email worker exists yet. The next delivery milestone needs a private Cloud Tasks worker, immutable send occurrences, recipient-level state, pre-send suppression, public unsubscribe, rolling-24-hour budgets, and safe handling of uncertain Gmail send outcomes before congregation sending can be enabled. Configure backups, secret-version/log/artifact retention and budget alerts before importing real member data; the current empty database does not yet have a backup schedule.
