import { randomUUID } from "node:crypto";
import { z } from "zod";
import { draftSchema, tokenSchema } from "../../../lib/data";
import { mergeDirectory, parseDirectory } from "../../../lib/directory";
import { readState, StateConflict, updateState } from "../../../lib/store";
import { cleanContent, renderEmail } from "../../../lib/templates";
import { authSetupErrors, googleMode, requireStaff } from "../../../lib/access";
import { senderStatus } from "../../../lib/sender-credentials";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const revision = z.number().int().nonnegative();
const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("preview"),
    memberId: z.string().max(254),
    template: draftSchema,
  }),
  z.object({ action: z.literal("review"), template: draftSchema }),
  z.object({ action: z.literal("saveDraft"), revision, draft: draftSchema }),
  z.object({ action: z.literal("saveToken"), revision, token: tokenSchema }),
  z.object({
    action: z.literal("import"),
    revision,
    csv: z.string().max(150000),
    commit: z.boolean(),
  }),
  z.object({ action: z.literal("sheetPreview") }),
  z.object({
    action: z.literal("suppress"),
    revision,
    memberId: z.string().max(254),
  }),
]);

function response(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  try {
    return response({
      state: await readState(),
      configuration: {
        storage:
          process.env.STORAGE_DRIVER === "firestore" ? "firestore" : "local",
        sheetsConfigured: Boolean(process.env.GOOGLE_SHEET_ID),
        sendingEnabled: false,
        authMode: googleMode() ? "google" : "local",
        googleConfigured: authSetupErrors().length === 0,
        identity,
        sender: await senderStatus(),
        project: process.env.GOOGLE_CLOUD_PROJECT || null,
        region: process.env.GOOGLE_CLOUD_REGION || "us-central1",
        timezone: process.env.CHURCH_TIMEZONE || "America/New_York",
      },
    });
  } catch {
    return response(
      {
        error:
          "Could not load workspace. Check server configuration and storage access.",
      },
      500,
    );
  }
}

export async function POST(request: Request) {
  const identity = await requireStaff(request);
  if (identity instanceof Response) return identity;
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return response({ error: "JSON required" }, 415);
    const reader = request.body?.getReader();
    if (!reader) return response({ error: "Request body required" }, 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length > 200000) {
        await reader.cancel();
        return response({ error: "Request too large" }, 413);
      }
      chunks.push(part.value);
    }
    const action = actionSchema.parse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    if (
      ["import", "sheetPreview", "suppress", "saveToken"].includes(
        action.action,
      ) &&
      identity.role !== "admin"
    ) {
      return response({ error: "Administrator access required" }, 403);
    }
    if (action.action === "review") {
      const state = await readState();
      const eligible = state.members.filter(
        (member) =>
          member.status === "subscribed" &&
          !state.suppressedEmails.includes(member.email),
      );
      return response({
        review: {
          eligible: eligible.length,
          issues: eligible.flatMap((member) =>
            renderEmail(action.template, member, state.tokens).errors.map(
              (error) => ({ email: member.email, error }),
            ),
          ),
          sendingEnabled: false,
        },
      });
    }
    if (action.action === "preview") {
      const state = await readState();
      const member = state.members.find(
        (entry) => entry.id === action.memberId,
      );
      if (!member) return response({ error: "Select an existing member" }, 400);
      return response({
        preview: renderEmail(action.template, member, state.tokens),
      });
    }
    if (action.action === "sheetPreview") {
      if (!process.env.GOOGLE_SHEET_ID)
        return response(
          {
            error:
              "Set GOOGLE_SHEET_ID and grant read-only spreadsheet access first.",
          },
          400,
        );
      try {
        const { readDirectorySheet } =
          await import("../../../lib/google-sheets");
        const csv = await readDirectorySheet();
        if (csv.length > 150000)
          return response({ error: "Sheet exceeds the import limit" }, 400);
        return response({ csv, importPreview: parseDirectory(csv) });
      } catch {
        return response(
          {
            error:
              "Could not read the configured Sheet. Check credentials, sharing, range and columns.",
          },
          400,
        );
      }
    }
    if (action.action === "import") {
      const preview = parseDirectory(action.csv);
      if (!action.commit) return response({ importPreview: preview });
      if (preview.errors.length || !preview.members.length)
        return response(
          {
            error:
              "Resolve import errors and include at least one valid row before importing.",
          },
          400,
        );
      const state = await updateState(action.revision, (current) => {
        const prior = current.imported ? current.members : [];
        current.suppressedEmails = [
          ...new Set([
            ...current.suppressedEmails,
            ...prior
              .filter((member) => member.status === "unsubscribed")
              .map((member) => member.email),
            ...preview.members
              .filter((member) => member.status === "unsubscribed")
              .map((member) => member.email),
          ]),
        ];
        current.members = mergeDirectory(
          current.members,
          preview.members,
          !current.imported,
          current.suppressedEmails,
        );
        current.imported = true;
      });
      return response({ state });
    }
    const identifier = randomUUID();
    const timestamp = new Date().toISOString();
    const state = await updateState(action.revision, (current) => {
      if (action.action === "saveDraft") {
        const draft = {
          ...action.draft,
          body: cleanContent(action.draft.body),
          id: action.draft.id || identifier,
          updatedAt: timestamp,
        };
        const existing = current.drafts.findIndex(
          (entry) => entry.id === draft.id,
        );
        if (existing < 0 && current.drafts.length >= 100)
          throw new Error("Draft limit reached");
        if (existing < 0) current.drafts.unshift(draft);
        else current.drafts[existing] = draft;
      } else if (action.action === "saveToken") {
        const token = {
          ...action.token,
          value:
            action.token.source === "content"
              ? cleanContent(action.token.value)
              : action.token.value,
        };
        const existing = current.tokens.findIndex(
          (entry) => entry.key === token.key,
        );
        if (existing < 0 && current.tokens.length >= 100)
          throw new Error("Token limit reached");
        if (existing < 0) current.tokens.push(token);
        else current.tokens[existing] = token;
        if (token.key === "church.name")
          current.churchName = token.value || token.fallback || "Our Church";
      } else {
        const member = current.members.find(
          (entry) => entry.id === action.memberId,
        );
        if (!member) throw new Error("Member not found");
        member.status = "unsubscribed";
        current.suppressedEmails = [
          ...new Set([...current.suppressedEmails, member.email]),
        ];
      }
    });
    return response({ state });
  } catch (error) {
    if (error instanceof StateConflict)
      return response({ error: error.message }, 409);
    if (error instanceof z.ZodError)
      return response(
        { error: error.issues[0]?.message || "Invalid request" },
        400,
      );
    if (error instanceof SyntaxError)
      return response({ error: "Invalid JSON" }, 400);
    return response(
      {
        error:
          "Could not save this change. Check the input and server storage.",
      },
      400,
    );
  }
}
