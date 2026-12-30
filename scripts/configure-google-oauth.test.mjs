import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const script = fileURLToPath(new URL("./configure-google-oauth.sh", import.meta.url));

async function runFixture(scenario) {
  const directory = await mkdtemp(path.join(tmpdir(), "church-oauth-script-"));
  try {
    const bin = path.join(directory, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "gcloud"), `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "$MOCK_COMMAND_LOG"
case "$*" in
  "secrets versions add "*) cat >/dev/null; printf 'projects/test/secrets/google-oauth-client-secret/versions/2\\n' ;;
  "run services describe "*) printf 'https://portal.example.org\\n' ;;
  "auth print-identity-token") printf 'fake-identity-token\\n' ;;
  *--no-invoker-iam-check*) if [[ "$MOCK_SCENARIO" == "policy-blocked" ]]; then exit 1; fi ;;
esac
`, { mode: 0o700 });
    await writeFile(path.join(bin, "curl"), `#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  */api/auth/session) printf '{"mode":"google","configured":true,"identity":null}' ;;
  */api/portal)
    if [[ "$MOCK_SCENARIO" == "unsafe-public-api" && "$*" != *Bearer* ]]; then printf '200'; else printf '401'; fi ;;
  */login) printf '200' ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
    const log = path.join(directory, "commands.log");
    const result = spawnSync("bash", [script, "--publish-login"], {
      cwd: directory,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        GOOGLE_CLIENT_ID: "123-test.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "fake-client-secret",
        GOOGLE_CLOUD_PROJECT: "test-project",
        MOCK_COMMAND_LOG: log,
        MOCK_SCENARIO: scenario,
      },
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(result.error, undefined);
    return { ...result, commands: await readFile(log, "utf8") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("publishes via the supported Cloud Run mode, without changing organization policy", async () => {
  const result = await runFixture("success");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.commands, /--no-invoker-iam-check/);
  assert.doesNotMatch(result.commands, /allUsers|org-policies/);
  assert.match(result.stdout, /Login page is public/);
  assert.doesNotMatch(result.stdout + result.stderr, /fake-client-secret|fake-identity-token/);
});

test("restores IAM protection if the public member API is not protected", async () => {
  const result = await runFixture("unsafe-public-api");
  assert.equal(result.status, 1);
  assert.match(result.commands, /--no-invoker-iam-check/);
  assert.match(result.commands, / --invoker-iam-check /);
  assert.match(result.stderr, /Restoring the Invoker IAM check/);
  assert.doesNotMatch(result.stdout, /Login page is public/);
});

test("explains provider policy rejection without trying to weaken organization policy", async () => {
  const result = await runFixture("policy-blocked");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Organization policies were not changed/);
  assert.doesNotMatch(result.commands, /allUsers|org-policies/);
  assert.doesNotMatch(result.stdout, /Login page is public/);
});