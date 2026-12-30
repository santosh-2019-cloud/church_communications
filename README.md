# Church Communications

Church office portal for Google Cloud, with Google Workspace as the planned sender. The active project is `church-communications`. No external marketing provider is required.

## Available Now

- Rich-text email composer, saved drafts, and server-rendered member previews.
- Staff-created church-wide tokens, member fields, and reusable HTML content blocks.
- Token validation, required values, fallbacks, HTML sanitization, and plain-text previews.
- CSV import preview and confirmation, with a read-only Google Sheets adapter.
- Explicit mailing eligibility, duplicate detection, and durable opt-out preservation.
- Local persistent storage, optimistic concurrency checks, and a preparatory Firestore adapter.
- Responsive congregation, merge-tag, draft, and connection screens.
- Google sign-in with encrypted sessions, exact staff allowlists, and admin/editor roles.
- Separate, admin-approved send-only Gmail connection with encrypted credential storage and disconnect/revocation.
- A non-root Cloud Run container and Google foundation setup script. See [GOOGLE_SETUP.md](GOOGLE_SETUP.md).

## Safety Boundary

**This is not yet a production mailer.** There is no sending endpoint. Staff authentication and Gmail OAuth are implemented; cloud client credentials, login access, and the Google redirect are configured and verified. Actual staff consent and mailbox approval still require browser sign-in. Scheduling, public unsubscribe, and bounce review remain pending. Production and Cloud Run API access require complete Google authentication setup, Firestore, Secret Manager, and an approved staff session; local bypass never works there. Do not remove these guards. Do not import real member data on an untrusted or shared development machine.

With `AUTH_MODE=local`, development API access requires localhost and same-origin writes. With `AUTH_MODE=google`, the app requires an approved Google session locally as well. The development server binds to `127.0.0.1`.

Billing, the Google foundation, container build, OAuth client configuration, and Cloud Run login deployment are complete in `church-communications`. The login page is public using Google's supported Invoker IAM check configuration; the member API denies anonymous requests with `401`. Organization policy remains unchanged. Neither CLI login nor deploying OAuth credentials approves Gmail access: complete staff sign-in and **Settings > Connect Gmail** next. Exact callback URLs and the credential-safe setup command are in [GOOGLE_SETUP.md](GOOGLE_SETUP.md).

## Run

Requires Node.js 22.18+ and npm.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Use another port with `npm run dev -- --port 3001` when needed. The initial directory is clearly labeled sample data; all sample email addresses use the reserved example.org domain.

Local drafts, tokens, contacts, and suppressions persist in the ignored `.data/portal.json` file. Local storage is for a single development process, not multiple Cloud Run instances. Do not commit this file or credentials. `DATA_DIRECTORY` can select an isolated directory for tests.

## Directory Contract

Google Sheets and CSV imports share these column names (spaces and hyphens normalize to underscores):

| Column                    | Meaning                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `email`                   | Required email address; duplicate addresses are rejected   |
| `member_id`               | Recommended stable directory ID; email is used when absent |
| `first_name`, `last_name` | Member names                                               |
| `email_opt_in`            | `yes`, `true`, or `1` for explicit mailing eligibility     |
| `status`                  | Optional `subscribed`, `unsubscribed`, or `inactive`       |
| `group`                   | Congregation group                                         |
| `custom_ministry`         | Example custom field for `{{member.custom.ministry}}`      |

Imports are **confirmed full snapshots**, not incremental uploads. Absent contacts become inactive. A first import replaces sample contacts. Missing or unclear permission stays inactive. An import cannot clear an opt-out, including when a previously suppressed address returns under a different member ID. An address change does not automatically transfer eligibility. Explicit opt-in values should reflect the church's actual permission records, not be filled indiscriminately.

Limits in this milestone: 150 KB CSV, 1,000 incoming rows, 100 tokens, 100 drafts, and 700 KB serialized workspace state. Current storage uses one bounded document; split into collections before adding large send histories. Invalid imports cannot be committed. Preview does not modify contacts. Shared household addresses need a household salutation in the source; one destination per import is enforced.

## Google Sheets Setup

Configure the optional values listed in [.env.example](.env.example) through a local, ignored `.env.local` file or the process environment:

- `GOOGLE_SHEET_ID`: ID of the communications spreadsheet.
- `GOOGLE_SHEET_RANGE`: defaults to `Members!A1:Z1001`.
- `STORAGE_DRIVER`: defaults to local; `firestore` enables the preparatory adapter with Application Default Credentials.
- `GOOGLE_CLOUD_PROJECT`: target project when using Google Cloud credentials.

Enable the Sheets API. Use approved Application Default Credentials, preferably service-account impersonation for local work. Share the spreadsheet as Viewer with that service account and grant only necessary IAM permissions. Do not download service-account private keys. The adapter requests `spreadsheets.readonly`; it never writes back.

Spreadsheet access covers the **entire file**, not just the configured tab. Use a separate communications-only spreadsheet if the source contains pastoral notes, finances, or other sensitive information. No public sharing or broad Drive scope is required. Actual Google credentials, spreadsheet access, and Firestore connectivity have not been tested in this milestone.

## Checks

```sh
npm test
npm run typecheck
npm run build
npx playwright install chromium
```

With the development server running:

```sh
npx playwright test
```

Set `PLAYWRIGHT_BASE_URL` when using a different port. Browser checks use sample-directory fixtures and temporarily edit the sample draft/service-time value, then restore them. Run them on a sample workspace, not a real directory. Screenshots and traces are ignored under `test-results/`. API tests use isolated temporary storage and never contact Google or send mail.

On macOS 12, the current Playwright Chromium download is unsupported. Browser checks were run with the installed Google Chrome, in isolated temporary profiles:

```sh
PLAYWRIGHT_CHANNEL=chrome npm run test:browser
```

## Next Milestones

1. Complete real staff sign-in and send-only mailbox approval. Foundation, web deployment, and OAuth configuration are complete. Configure backups and budget alerts before importing real members. No credentials should be sent through chat.
2. Deploy a private sending worker alongside the existing web service. Add Firestore occurrence/recipient collections, Cloud Scheduler, and authenticated Cloud Tasks delivery. Use immutable content snapshots and rolling-24-hour budgets with reserve for staff email.
3. Implement public unsubscribe and pre-send suppression checks, approval, pause/cancel, quota handling, manual bounce review, and audit history. Gmail acceptance is not delivery confirmation. Gmail has no general exactly-once send guarantee; uncertain outcomes require review, not blind retries.
4. Verify Workspace account-specific limits and SPF/DKIM/DMARC. Run a consent-based staff pilot before enabling any congregation sends.

The staff login is available at `https://church-portal-227522717603.us-central1.run.app/login`. Anonymous member API requests receive `401`. Organization domain-restricted sharing prevents `allUsers` IAM bindings, so the web service uses Google's documented public-service mode while retaining application staff authentication. DNS changes, mailbox approval, and real sends have not been performed. Hosting, build, storage and logging resources may incur usage costs.

## Assets

Church image: [Unsplash image](https://images.unsplash.com/photo-1438032005730-c779502df39b). The preview's decorative cover is not yet part of an outbound email layout; that layout belongs to the sending milestone. Fonts are bundled locally through Fontsource.
