import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginGoogleFlow,
  finishGoogleFlow,
  GMAIL_SEND_SCOPE,
} from "./google-oauth";
import { issueSession, openPayload, SESSION_COOKIE } from "./access";
import { readSenderCredentials, senderStatus } from "./sender-credentials";
import { GET, POST } from "../app/api/auth/[action]/route";

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  verifyIdToken: vi.fn(),
  generateAuthUrl: vi.fn(),
}));
vi.mock("google-auth-library", () => ({
  CodeChallengeMethod: { S256: "S256" },
  OAuth2Client: class {
    generateCodeVerifierAsync = async () => ({
      codeVerifier: "test-verifier",
      codeChallenge: "test-challenge",
    });
    generateAuthUrl = mocks.generateAuthUrl;
    getToken = mocks.getToken;
    verifyIdToken = mocks.verifyIdToken;
  },
}));

let temporary: string;
const origin = "http://127.0.0.1:3000";
beforeEach(async () => {
  temporary = await mkdtemp(path.join(tmpdir(), "church-oauth-"));
  vi.stubEnv("DATA_DIRECTORY", temporary);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("K_SERVICE", "");
  vi.stubEnv("APP_URL", origin);
  vi.stubEnv("AUTH_SESSION_SECRET", Buffer.alloc(32, 7).toString("base64url"));
  vi.stubEnv("AUTH_ADMIN_EMAILS", "docs@stgregoriosnc.org");
  vi.stubEnv("GOOGLE_SENDER_EMAIL", "docs@stgregoriosnc.org");
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
  vi.stubEnv("CREDENTIAL_STORE", "local");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("AUTH_MODE", "google");
  mocks.generateAuthUrl.mockReturnValue(
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  mocks.getToken.mockResolvedValue({
    tokens: {
      id_token: "test-id-token",
      refresh_token: "private-test-refresh",
      scope: `openid email ${GMAIL_SEND_SCOPE}`,
    },
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await rm(temporary, { recursive: true, force: true });
});

async function mockIdentity(
  transaction: string,
  email = "docs@stgregoriosnc.org",
  verified = true,
) {
  const claims = await openPayload(transaction, "oauth");
  mocks.verifyIdToken.mockResolvedValue({
    getPayload: () => ({
      sub: "google-user",
      email,
      email_verified: verified,
      nonce: claims.nonce,
    }),
  });
  return claims;
}

describe("Google login and mailbox connection", () => {
  it("fails closed before setup and never connects a mailbox anonymously", async () => {
    const context = (action: string) => ({
      params: Promise.resolve({ action }),
    });
    expect(
      (
        await POST(
          new Request(`${origin}/api/auth/connect`, {
            method: "POST",
            headers: { origin },
          }),
          context("connect"),
        )
      ).status,
    ).toBe(401);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(
      (await GET(new Request(`${origin}/api/auth/signin`), context("signin")))
        .status,
    ).toBe(503);
  });
  it("clears the transaction cookie after a successful callback and issues a staff session", async () => {
    const flow = await beginGoogleFlow("login");
    const claims = await mockIdentity(flow.transaction);
    const request = new Request(
      `${origin}/api/auth/callback?code=test-code&state=${claims.state}`,
      { headers: { cookie: `church_oauth=${flow.transaction}` } },
    );
    const response = await GET(request, {
      params: Promise.resolve({ action: "callback" }),
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${origin}/`);
    expect(response.headers.get("set-cookie")).toContain("church_session=");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it("requests identity only for login, with PKCE and a nonce", async () => {
    const flow = await beginGoogleFlow("login");
    expect(mocks.generateAuthUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: ["openid", "email"],
        code_challenge: "test-challenge",
        include_granted_scopes: false,
      }),
    );
    const claims = await mockIdentity(flow.transaction);
    expect(new URL(flow.url).searchParams.get("nonce")).toBe(claims.nonce);
    const result = await finishGoogleFlow(
      new Request(origin),
      flow.transaction,
      "code",
      claims.state as string,
    );
    expect(result.session).toBeTruthy();
    expect(mocks.verifyIdToken).toHaveBeenCalledWith({
      idToken: "test-id-token",
      audience: "test-client",
    });
  });
  it("rejects state mismatch before exchanging the authorization code", async () => {
    const flow = await beginGoogleFlow("login");
    await expect(
      finishGoogleFlow(
        new Request(origin),
        flow.transaction,
        "code",
        "wrong-state",
      ),
    ).rejects.toThrow("state mismatch");
    expect(mocks.getToken).not.toHaveBeenCalled();
  });
  it("rejects an ID token with the wrong nonce", async () => {
    const flow = await beginGoogleFlow("login");
    const claims = await mockIdentity(flow.transaction);
    mocks.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "user",
        email: "docs@stgregoriosnc.org",
        email_verified: true,
        nonce: "wrong-nonce",
      }),
    });
    await expect(
      finishGoogleFlow(
        new Request(origin),
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("nonce");
  });
  it("does not save a mailbox when send-only scope was denied", async () => {
    const session = await issueSession("docs@stgregoriosnc.org", "admin-user");
    const request = new Request(origin, {
      headers: { cookie: `${SESSION_COOKIE}=${session}` },
    });
    const { readSession } = await import("./access");
    const flow = await beginGoogleFlow(
      "mailbox",
      (await readSession(request))!,
    );
    const claims = await mockIdentity(flow.transaction);
    mocks.getToken.mockResolvedValue({
      tokens: {
        id_token: "test-id-token",
        refresh_token: "private-test-refresh",
        scope: "openid email",
      },
    });
    await expect(
      finishGoogleFlow(
        request,
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("not granted");
    expect(await readSenderCredentials()).toBeNull();
  });
  it("rejects unverified and unapproved Google identities", async () => {
    const flow = await beginGoogleFlow("login");
    const claims = await mockIdentity(flow.transaction, "other@example.org");
    await expect(
      finishGoogleFlow(
        new Request(origin),
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("not approved");
    await mockIdentity(flow.transaction, "docs@stgregoriosnc.org", false);
    await expect(
      finishGoogleFlow(
        new Request(origin),
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("identity");
  });
  it("binds mailbox approval to the initiating admin and stores no plaintext refresh token", async () => {
    const session = await issueSession("docs@stgregoriosnc.org", "admin-user");
    const request = new Request(origin, {
      headers: { cookie: `${SESSION_COOKIE}=${session}` },
    });
    const { readSession } = await import("./access");
    const actor = await readSession(request);
    const flow = await beginGoogleFlow("mailbox", actor!);
    const claims = await mockIdentity(flow.transaction);
    await expect(
      finishGoogleFlow(
        new Request(origin),
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("session changed");
    expect(
      (
        await finishGoogleFlow(
          request,
          flow.transaction,
          "code",
          claims.state as string,
        )
      ).connected,
    ).toBe(true);
    expect((await readSenderCredentials())?.email).toBe(
      "docs@stgregoriosnc.org",
    );
    expect(
      await readFile(path.join(temporary, "sender.enc"), "utf8"),
    ).not.toContain("private-test-refresh");
    const status = await senderStatus();
    expect(status.connected).toBe(true);
    expect(JSON.stringify(status)).not.toContain("private-test-refresh");
  });
  it("rejects a different sender mailbox", async () => {
    const session = await issueSession("docs@stgregoriosnc.org", "admin-user");
    const request = new Request(origin, {
      headers: { cookie: `${SESSION_COOKIE}=${session}` },
    });
    const { readSession } = await import("./access");
    const flow = await beginGoogleFlow(
      "mailbox",
      (await readSession(request))!,
    );
    const claims = await mockIdentity(
      flow.transaction,
      "other@stgregoriosnc.org",
    );
    await expect(
      finishGoogleFlow(
        request,
        flow.transaction,
        "code",
        claims.state as string,
      ),
    ).rejects.toThrow("configured church mailbox");
    expect(await readSenderCredentials()).toBeNull();
  });
});
