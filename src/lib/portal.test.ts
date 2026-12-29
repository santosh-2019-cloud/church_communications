import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/portal/route";
import { localAccessError } from "./access";

const origin = "http://127.0.0.1:3000";
const request = (body: unknown, requestOrigin = origin) =>
  new Request(`${origin}/api/portal`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: requestOrigin },
    body: JSON.stringify(body),
  });
let temporary: string;

beforeAll(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "church-portal-"));
  vi.stubEnv("DATA_DIRECTORY", temporary);
  vi.stubEnv("STORAGE_DRIVER", "local");
  vi.stubEnv("AUTH_MODE", "local");
  vi.stubEnv("CREDENTIAL_STORE", "local");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(temporary, { recursive: true, force: true });
});

describe("portal API", () => {
  it("uses validated browser host when Next.js normalizes the internal URL", () => {
    expect(
      localAccessError(
        new Request("http://localhost:3000/api/portal", {
          method: "POST",
          headers: { host: "127.0.0.1:3000", origin },
        }),
      ),
    ).toBeNull();
    expect(
      localAccessError(
        new Request(`${origin}/api/portal`, {
          headers: { host: "untrusted.example" },
        }),
      )?.status,
    ).toBe(403);
  });
  it("rejects cross-origin writes and all cloud access", async () => {
    expect((await POST(request({}, "http://other.example"))).status).toBe(403);
    vi.stubEnv("K_SERVICE", "cloud-service");
    expect((await GET(new Request(`${origin}/api/portal`))).status).toBe(503);
    vi.stubEnv("K_SERVICE", "");
  });
  it("persists token changes and rejects stale revisions", async () => {
    const loaded = await (
      await GET(new Request(`${origin}/api/portal`))
    ).json();
    const token = { ...loaded.state.tokens[4], value: "Test Church" };
    const first = await POST(
      request({ action: "saveToken", revision: 0, token }),
    );
    expect(first.status).toBe(200);
    const updated = await (
      await GET(new Request(`${origin}/api/portal`))
    ).json();
    expect(updated.state.churchName).toBe("Test Church");
    expect(
      (await POST(request({ action: "saveToken", revision: 0, token }))).status,
    ).toBe(409);
  });
  it("previews and commits directory changes with persistent suppression", async () => {
    const csv =
      "member_id,email,email_opt_in,status\n1,one@example.org,yes,unsubscribed";
    const preview = await (
      await POST(request({ action: "import", revision: 1, csv, commit: false }))
    ).json();
    expect(preview.importPreview.members).toHaveLength(1);
    expect(
      (
        await POST(
          request({ action: "import", revision: 1, csv, commit: true }),
        )
      ).status,
    ).toBe(200);
    const changed = "member_id,email,email_opt_in\n1,two@example.org,yes";
    expect(
      (
        await POST(
          request({
            action: "import",
            revision: 2,
            csv: changed,
            commit: true,
          }),
        )
      ).status,
    ).toBe(200);
    const reimport = "member_id,email,email_opt_in\n2,one@example.org,yes";
    const result = await (
      await POST(
        request({ action: "import", revision: 3, csv: reimport, commit: true }),
      )
    ).json();
    expect(
      result.state.members.find(
        (member: { email: string }) => member.email === "one@example.org",
      ).status,
    ).toBe("unsubscribed");
  });
  it("never exposes a sending action", async () => {
    expect((await POST(request({ action: "send" }))).status).toBe(400);
  });
});
