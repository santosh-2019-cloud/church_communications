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

## Current Blockers

Google rejected paid API activation because **this project has no linked billing account**. Link billing in the [Google Cloud Console](https://console.cloud.google.com/billing/linkedaccount?project=church-communications). No billing account was selected automatically.

A Google OAuth **Web application** client must also be created in the [Google Auth Platform](https://console.cloud.google.com/auth/overview?project=church-communications). Google Cloud's normal CLI does not create this Workspace web client. Do not substitute an IAP OAuth client or a service-account key.

No live OAuth consent, Gmail authorization, Sheets access, Firestore access, container deployment, or actual email delivery has been verified yet. Automated OAuth tests use a mocked Google client; production must complete a real staff pilot.

## Local Google Login

1. Enable the Gmail and Sheets APIs for this project. Configure the OAuth audience as **Internal** if the project belongs to the church's Workspace organization. If Internal is unavailable, the administrator must resolve organization ownership or configure the appropriate External audience and verification. External testing-mode refresh tokens can expire; do not leave a production mailer in testing mode.
2. Register a Web application OAuth client with this exact redirect URI: `http://127.0.0.1:3000/api/auth/callback`. Use `localhost` only if `APP_URL`, the browser URL, and registered redirect URI all use it consistently. Login and mailbox connection use the same callback.
3. Configure `openid`, `email`, and `https://www.googleapis.com/auth/gmail.send`. The app requests identity only for staff login, and send-only/offline access separately when an administrator connects the mailbox. Approve access under Workspace app controls when required.
4. Enter `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` directly into the ignored `.env.local` file in the editor. Do not paste credentials into chat or commit them. Set `AUTH_SESSION_SECRET` to a cryptographically random 32-byte base64url value generated privately in your terminal or approved secret manager. The value must remain stable across app restarts; changing it invalidates sessions and locally encrypted mailbox credentials.
5. Set `AUTH_MODE=google` in that file. Keep `APP_URL=http://127.0.0.1:3000` for local work. Required non-secret admin, sender, project, region and timezone values are already present.
6. Open `/login`, sign in as the approved administrator, then use **Settings > Connect Gmail**. Select `docs@stgregoriosnc.org` and approve send-only access. A different sender is rejected, even if it is another church account.

Local mode is explicitly for development. It never works on Cloud Run or with `NODE_ENV=production`. In Google mode, every API request requires a valid encrypted session; staff membership and role are checked again on every request. Editors can compose and preview; directory changes, suppression, token settings, and mailbox administration require an admin.

Sessions expire after eight hours. OAuth state, nonce, PKCE verifier, and admin session binding protect the callback. Mailbox refresh tokens are encrypted in the ignored `.data/sender.enc` file locally, and in a Secret Manager version in cloud mode. Tokens are never returned to the browser. Disconnect also attempts Google revocation and warns if Google cannot confirm it. Changing the session key requires mailbox reconnection; old Secret Manager versions need an explicit retention/disable policy before production.

Do not log OAuth callback query strings, authorization codes, or tokens. Configure access-log redaction/exclusions for the callback and appropriate retention before live deployment. The callback uses no-referrer responses and emits no token details from the application.

## Cloud Foundation

After billing is linked, run:

```sh
bash scripts/bootstrap-google.sh
```

This enables current app APIs, creates a runtime service account, a default Firestore database only if one is absent, a regional Artifact Registry repository, and three Secret Manager containers. A session key is generated directly into Secret Manager if none exists; its value is not printed. The runtime account gets Firestore data access, access to the three specific secrets, and version-add permission only for mailbox credentials. It gets no project-owner or service-account-key permissions.

Review existing Firestore mode/location before running. The script does not migrate or replace an existing database, create a billing account, deploy the app, create recurring jobs, or send messages. It requires an authorized setup identity with API, IAM, Firestore, Artifact Registry, and Secret Manager administration permissions. Usage may incur charges; set billing alerts and a retention policy for logs, artifacts and secrets.

## Cloud Run Container

The Dockerfile builds Next.js standalone output on Node 22 and runs as an unprivileged user. The Docker context excludes local environment files, member data, credentials, tests results, and Git metadata.

Once the foundation is ready:

```sh
gcloud builds submit --project=church-communications --tag=us-central1-docker.pkg.dev/church-communications/church-apps/portal:initial
```

The project's build identity needs Artifact Registry writer access on `church-apps`; organization policy may also require an explicit build service account and logs bucket. Review this before the first build. Build and registry costs are not assumed free.

Deploy initially with **no mail capability**, and keep missing auth configuration fail-closed. Obtain the stable Cloud Run service URL, register its `/api/auth/callback` URI with Google, add the OAuth client secret through Secret Manager's secure console, and configure the service completely before sharing it with staff. The app requires these runtime settings:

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

The actual Cloud Run deployment is not performed while billing and OAuth client setup remain unresolved. No scheduler or email worker exists yet. The next delivery milestone needs a private Cloud Tasks worker, immutable send occurrences, recipient-level state, pre-send suppression, public unsubscribe, rolling-24-hour budgets, and safe handling of uncertain Gmail send outcomes before congregation sending can be enabled.
