import { randomUUID } from "node:crypto";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { z } from "zod";
import {
  appOrigin,
  issueSession,
  openPayload,
  readSession,
  roleForEmail,
  sealPayload,
  type StaffIdentity,
} from "./access";
import {
  readSenderCredentials,
  saveSenderCredentials,
} from "./sender-credentials";

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const transactionSchema = z.object({
  flow: z.enum(["login", "mailbox"]),
  state: z.string().min(1),
  nonce: z.string().min(1),
  verifier: z.string().min(1),
  actorSessionId: z.string().optional(),
});

function oauthClient() {
  return new OAuth2Client({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: `${appOrigin()}/api/auth/callback`,
  });
}

export async function beginGoogleFlow(
  flow: "login" | "mailbox",
  actor?: StaffIdentity,
): Promise<{ url: string; transaction: string }> {
  if (
    flow === "mailbox" &&
    (!actor ||
      actor.role !== "admin" ||
      !z.email().safeParse(process.env.GOOGLE_SENDER_EMAIL).success)
  )
    throw new Error(
      "Mailbox connection requires an administrator and configured sender",
    );
  const client = oauthClient();
  const { codeVerifier, codeChallenge } =
    await client.generateCodeVerifierAsync();
  const state = randomUUID();
  const nonce = randomUUID();
  const url = new URL(
    client.generateAuthUrl({
      access_type: flow === "mailbox" ? "offline" : "online",
      scope:
        flow === "mailbox"
          ? ["openid", "email", GMAIL_SEND_SCOPE]
          : ["openid", "email"],
      state,
      code_challenge: codeChallenge,
      code_challenge_method: CodeChallengeMethod.S256,
      prompt: flow === "mailbox" ? "consent select_account" : "select_account",
      include_granted_scopes: false,
      ...(flow === "mailbox"
        ? { login_hint: process.env.GOOGLE_SENDER_EMAIL }
        : {}),
    }),
  );
  url.searchParams.set("nonce", nonce);
  const transaction = await sealPayload(
    {
      flow,
      state,
      nonce,
      verifier: codeVerifier,
      ...(actor ? { actorSessionId: actor.sessionId } : {}),
    },
    "oauth",
    "10m",
  );
  return { url: url.toString(), transaction };
}

export async function finishGoogleFlow(
  request: Request,
  encodedTransaction: string,
  code: string,
  state: string,
): Promise<{ session?: string; connected?: boolean }> {
  const transaction = transactionSchema.parse(
    await openPayload(encodedTransaction, "oauth"),
  );
  if (state !== transaction.state) throw new Error("OAuth state mismatch");
  if (transaction.flow === "mailbox") {
    const actor = await readSession(request);
    if (
      !actor ||
      actor.role !== "admin" ||
      actor.sessionId !== transaction.actorSessionId
    )
      throw new Error("Mailbox approval session changed");
  }
  const client = oauthClient();
  const { tokens } = await client.getToken({
    code,
    codeVerifier: transaction.verifier,
  });
  if (!tokens.id_token)
    throw new Error("Google did not return a verified identity");
  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  const identity = ticket.getPayload() as
    | { sub?: string; email?: string; email_verified?: boolean; nonce?: string }
    | undefined;
  if (
    !identity?.sub ||
    !identity.email ||
    identity.email_verified !== true ||
    identity.nonce !== transaction.nonce
  )
    throw new Error("Google identity or nonce is invalid");
  const email = identity.email.toLowerCase();
  if (transaction.flow === "login") {
    if (!roleForEmail(email)) throw new Error("Staff address is not approved");
    return { session: await issueSession(email, identity.sub) };
  }
  if (email !== process.env.GOOGLE_SENDER_EMAIL?.trim().toLowerCase())
    throw new Error("Only the configured church mailbox can be connected");
  if (!tokens.scope?.split(" ").includes(GMAIL_SEND_SCOPE))
    throw new Error("Send-only mailbox approval was not granted");
  const previous = tokens.refresh_token ? null : await readSenderCredentials();
  const refreshToken =
    tokens.refresh_token ||
    (previous?.email === email ? previous.refreshToken : null);
  if (!refreshToken)
    throw new Error(
      "Offline mailbox approval is required; reconnect with consent",
    );
  const actor = await readSession(request);
  await saveSenderCredentials({
    email,
    refreshToken,
    connectedAt: new Date().toISOString(),
    connectedBy: actor!.email,
  });
  return { connected: true };
}

export async function disconnectGoogleSender(): Promise<boolean> {
  const credentials = await readSenderCredentials();
  await saveSenderCredentials(null);
  if (!credentials) return true;
  try {
    await oauthClient().revokeToken(credentials.refreshToken);
    return true;
  } catch {
    return false;
  }
}
