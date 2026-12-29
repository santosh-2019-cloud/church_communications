import { randomUUID } from "node:crypto";
import { parseCookie, stringifySetCookie } from "cookie";
import { EncryptJWT, jwtDecrypt, type JWTPayload } from "jose";
import { z } from "zod";

export type StaffIdentity = {
  sub: string;
  email: string;
  role: "admin" | "editor";
  sessionId: string;
};

export const SESSION_COOKIE = "church_session";
export const OAUTH_COOKIE = "church_oauth";
const sessionSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  sessionId: z.string().min(1),
});
const emailList = (value: string | undefined) =>
  (value || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

export function cloudRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" || Boolean(process.env.K_SERVICE)
  );
}

export function googleMode(): boolean {
  return process.env.AUTH_MODE === "google";
}

export function appOrigin(): string {
  const url = new URL(process.env.APP_URL || "http://127.0.0.1:3000");
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error("APP_URL must be an origin");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      !cloudRuntime() &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  )
    throw new Error("APP_URL requires HTTPS outside local development");
  return url.origin;
}

export function authSetupErrors(): string[] {
  const errors: string[] = [];
  if (!googleMode()) errors.push("AUTH_MODE=google");
  if (!process.env.GOOGLE_CLIENT_ID) errors.push("GOOGLE_CLIENT_ID");
  if (!process.env.GOOGLE_CLIENT_SECRET) errors.push("GOOGLE_CLIENT_SECRET");
  if (!/^[A-Za-z0-9_-]{43}$/.test(process.env.AUTH_SESSION_SECRET || ""))
    errors.push("AUTH_SESSION_SECRET (32-byte base64url value)");
  const admins = emailList(process.env.AUTH_ADMIN_EMAILS);
  if (
    !admins.length ||
    [...admins, ...emailList(process.env.AUTH_EDITOR_EMAILS)].some(
      (email) => !z.email().safeParse(email).success,
    )
  )
    errors.push("AUTH_ADMIN_EMAILS / AUTH_EDITOR_EMAILS");
  try {
    appOrigin();
  } catch {
    errors.push("APP_URL");
  }
  if (cloudRuntime() && process.env.STORAGE_DRIVER !== "firestore")
    errors.push("STORAGE_DRIVER=firestore");
  if (cloudRuntime() && process.env.CREDENTIAL_STORE !== "secret-manager")
    errors.push("CREDENTIAL_STORE=secret-manager");
  return errors;
}

export function roleForEmail(email: string): StaffIdentity["role"] | null {
  const normalized = email.toLowerCase();
  if (emailList(process.env.AUTH_ADMIN_EMAILS).includes(normalized))
    return "admin";
  if (emailList(process.env.AUTH_EDITOR_EMAILS).includes(normalized))
    return "editor";
  return null;
}

function sessionKey(): Uint8Array {
  const secret = process.env.AUTH_SESSION_SECRET || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret))
    throw new Error("Session secret is not configured");
  return Buffer.from(secret, "base64url");
}

export async function sealPayload(
  payload: JWTPayload,
  purpose: string,
  lifetime: string,
): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer(appOrigin())
    .setAudience(`church/${purpose}`)
    .setIssuedAt()
    .setExpirationTime(lifetime)
    .encrypt(sessionKey());
}

export async function openPayload(
  token: string,
  purpose: string,
): Promise<JWTPayload> {
  const { payload } = await jwtDecrypt(token, sessionKey(), {
    issuer: appOrigin(),
    audience: `church/${purpose}`,
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return payload;
}

export function cookieValue(
  request: Request,
  name: string,
): string | undefined {
  return parseCookie(request.headers.get("cookie") || "")[name];
}

export function setPrivateCookie(
  response: Response,
  name: string,
  value: string,
  maxAge: number,
): void {
  response.headers.append(
    "Set-Cookie",
    stringifySetCookie({
      name,
      value,
      path: "/",
      httpOnly: true,
      secure: appOrigin().startsWith("https:"),
      sameSite: "lax",
      maxAge,
    }),
  );
}

export async function issueSession(
  email: string,
  sub: string,
): Promise<string> {
  if (!roleForEmail(email)) throw new Error("Staff address is not approved");
  return sealPayload(
    { email: email.toLowerCase(), sub, sessionId: randomUUID() },
    "session",
    "8h",
  );
}

export async function readSession(
  request: Request,
): Promise<StaffIdentity | null> {
  const cookie = cookieValue(request, SESSION_COOKIE);
  if (!cookie) return null;
  try {
    const data = sessionSchema.parse(await openPayload(cookie, "session"));
    const role = roleForEmail(data.email);
    return role ? { ...data, role } : null;
  } catch {
    return null;
  }
}

function denied(error: string, status: number): Response {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function localAccessError(request: Request): Response | null {
  if (cloudRuntime())
    return denied(
      "Google staff authentication is required for cloud access.",
      503,
    );
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host))
    return denied("Local access only", 403);
  if (
    request.method !== "GET" &&
    request.headers.get("origin") !== `${url.protocol}//${host}`
  )
    return denied("Same-origin request required", 403);
  return null;
}

export async function requireStaff(
  request: Request,
  requiredRole: StaffIdentity["role"] = "editor",
): Promise<StaffIdentity | Response> {
  if (!googleMode()) {
    const error = localAccessError(request);
    return (
      error || {
        sub: "local-development",
        email: "local@localhost.invalid",
        role: "admin",
        sessionId: "local",
      }
    );
  }
  if (authSetupErrors().length)
    return denied(
      "Google sign-in setup is incomplete. Contact the church administrator.",
      503,
    );
  if (request.method !== "GET" && request.headers.get("origin") !== appOrigin())
    return denied("Same-origin request required", 403);
  const session = await readSession(request);
  if (!session) return denied("Sign in with an approved staff account.", 401);
  if (requiredRole === "admin" && session.role !== "admin")
    return denied("Administrator access required", 403);
  return session;
}
