import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cloudRuntime, openPayload, sealPayload } from "./access";

const senderSchema = z.object({
  email: z.email(),
  refreshToken: z.string().min(1).max(10000),
  connectedAt: z.iso.datetime(),
  connectedBy: z.email(),
});
export type SenderCredentials = z.infer<typeof senderSchema>;
export type SenderStatus = {
  connected: boolean;
  email: string | null;
  connectedAt: string | null;
  expectedEmail: string | null;
  error?: string;
};

async function secretReference() {
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  const secret =
    process.env.GOOGLE_SENDER_SECRET_ID || "gmail-sender-credentials";
  if (!project || !/^[a-zA-Z0-9_-]+$/.test(secret))
    throw new Error("Sender secret is not configured");
  const { SecretManagerServiceClient } =
    await import("@google-cloud/secret-manager");
  return {
    client: new SecretManagerServiceClient(),
    name: `projects/${project}/secrets/${secret}`,
  };
}

function localDirectory() {
  if (cloudRuntime())
    throw new Error("Cloud credentials require Secret Manager");
  return process.env.DATA_DIRECTORY || path.join(process.cwd(), ".data");
}

export async function readSenderCredentials(): Promise<SenderCredentials | null> {
  let encoded: string;
  if (process.env.CREDENTIAL_STORE === "secret-manager") {
    const { client, name } = await secretReference();
    try {
      const [version] = await client.accessSecretVersion({
        name: `${name}/versions/latest`,
      });
      encoded = Buffer.from(version.payload?.data || "").toString("utf8");
    } catch (error) {
      if ((error as { code?: number }).code === 5) return null;
      throw error;
    }
  } else {
    try {
      encoded = await readFile(
        path.join(localDirectory(), "sender.enc"),
        "utf8",
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  if (!encoded || encoded === "disconnected") return null;
  return senderSchema.parse(await openPayload(encoded, "sender"));
}

export async function saveSenderCredentials(
  credentials: SenderCredentials | null,
): Promise<void> {
  const encoded = credentials
    ? await sealPayload(senderSchema.parse(credentials), "sender", "365d")
    : "disconnected";
  if (process.env.CREDENTIAL_STORE === "secret-manager") {
    const { client, name } = await secretReference();
    await client.addSecretVersion({
      parent: name,
      payload: { data: Buffer.from(encoded) },
    });
    return;
  }
  const directory = localDirectory();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `${randomUUID()}.tmp`);
  await writeFile(temporary, encoded, { mode: 0o600 });
  await rename(temporary, path.join(directory, "sender.enc"));
}

export async function senderStatus(): Promise<SenderStatus> {
  const expectedEmail =
    process.env.GOOGLE_SENDER_EMAIL?.trim().toLowerCase() || null;
  try {
    const credentials = await readSenderCredentials();
    const connected = Boolean(
      credentials && expectedEmail && credentials.email === expectedEmail,
    );
    return {
      connected,
      email: connected ? credentials!.email : null,
      connectedAt: connected ? credentials!.connectedAt : null,
      expectedEmail,
    };
  } catch {
    return {
      connected: false,
      email: null,
      connectedAt: null,
      expectedEmail,
      error:
        "Sender credential store is unavailable. Reconnect or check secret access.",
    };
  }
}
