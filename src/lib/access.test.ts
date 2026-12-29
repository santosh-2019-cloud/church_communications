import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appOrigin,
  authSetupErrors,
  issueSession,
  openPayload,
  readSession,
  requireStaff,
  sealPayload,
  SESSION_COOKIE,
  setPrivateCookie,
} from "./access";
import { POST as portalPost } from "../app/api/portal/route";
import { initialState } from "./data";

const origin = "http://127.0.0.1:3000";
const request = (cookie = "", method = "GET") =>
  new Request(`${origin}/api/portal`, { method, headers: { cookie, origin } });

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("K_SERVICE", "");
  vi.stubEnv("AUTH_MODE", "google");
  vi.stubEnv("APP_URL", origin);
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("AUTH_SESSION_SECRET", Buffer.alloc(32, 7).toString("base64url"));
  vi.stubEnv("AUTH_ADMIN_EMAILS", "docs@stgregoriosnc.org");
  vi.stubEnv("AUTH_EDITOR_EMAILS", "editor@stgregoriosnc.org");
});
afterEach(() => vi.unstubAllEnvs());

describe("staff access", () => {
  it("rejects editor changes to protected portal settings before touching storage", async () => {
    const token = await issueSession("editor@stgregoriosnc.org", "editor-user");
    const response = await portalPost(
      new Request(`${origin}/api/portal`, {
        method: "POST",
        headers: {
          origin,
          cookie: `${SESSION_COOKIE}=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "saveToken",
          revision: 0,
          token: initialState().tokens[0],
        }),
      }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: "Administrator access required",
    });
  });
  it("requires a session in Google mode", async () => {
    expect(authSetupErrors()).toEqual([]);
    expect(((await requireStaff(request())) as Response).status).toBe(401);
  });
  it("issues encrypted sessions, reloads roles and enforces admin access", async () => {
    const token = await issueSession("editor@stgregoriosnc.org", "google-user");
    const sessionRequest = request(`${SESSION_COOKIE}=${token}`);
    expect(await requireStaff(sessionRequest)).toMatchObject({
      email: "editor@stgregoriosnc.org",
      role: "editor",
    });
    expect(
      ((await requireStaff(sessionRequest, "admin")) as Response).status,
    ).toBe(403);
    vi.stubEnv("AUTH_EDITOR_EMAILS", "");
    expect(await readSession(sessionRequest)).toBeNull();
  });
  it("rejects expired, altered and wrong-purpose cookies", async () => {
    const expired = await sealPayload(
      { email: "docs@stgregoriosnc.org", sub: "user", sessionId: "one" },
      "session",
      "-1s",
    );
    expect(
      await readSession(request(`${SESSION_COOKIE}=${expired}`)),
    ).toBeNull();
    const token = await issueSession("docs@stgregoriosnc.org", "user");
    expect(
      await readSession(
        request(`${SESSION_COOKIE}=${token.slice(0, -8)}tampered`),
      ),
    ).toBeNull();
    await expect(openPayload(token, "oauth")).rejects.toThrow();
  });
  it("blocks cross-origin writes and unapproved addresses", async () => {
    const token = await issueSession("docs@stgregoriosnc.org", "user");
    expect(
      (
        (await requireStaff(
          new Request(`${origin}/api/portal`, {
            method: "POST",
            headers: {
              cookie: `${SESSION_COOKIE}=${token}`,
              origin: "https://untrusted.example",
            },
          }),
        )) as Response
      ).status,
    ).toBe(403);
    await expect(
      issueSession("other@stgregoriosnc.org", "other"),
    ).rejects.toThrow();
  });
  it("never permits local bypass in production or Cloud Run", async () => {
    vi.stubEnv("AUTH_MODE", "local");
    vi.stubEnv("K_SERVICE", "cloud");
    expect(((await requireStaff(request())) as Response).status).toBe(503);
    vi.stubEnv("AUTH_MODE", "google");
    expect(authSetupErrors()).toContain("STORAGE_DRIVER=firestore");
    expect(() => appOrigin()).toThrow();
  });
  it("requires a staff session even when production Google setup is complete", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://portal.example.org");
    vi.stubEnv("STORAGE_DRIVER", "firestore");
    vi.stubEnv("CREDENTIAL_STORE", "secret-manager");
    expect(authSetupErrors()).toEqual([]);
    expect(
      (
        (await requireStaff(
          new Request("https://portal.example.org/api/portal"),
        )) as Response
      ).status,
    ).toBe(401);
  });
  it("sets host-only, HttpOnly cookies and requires HTTPS for cloud", () => {
    const response = new Response();
    setPrivateCookie(response, SESSION_COOKIE, "test", 10);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=Lax");
    expect(response.headers.get("set-cookie")).not.toContain("Domain=");
    vi.stubEnv("APP_URL", "https://portal.example.org");
    const secure = new Response();
    setPrivateCookie(secure, SESSION_COOKIE, "test", 10);
    expect(secure.headers.get("set-cookie")).toContain("Secure");
    vi.stubEnv("APP_URL", "https://portal.example.org/unsafe");
    expect(authSetupErrors()).toContain("APP_URL");
  });
});
