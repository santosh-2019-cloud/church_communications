import {
  appOrigin,
  authSetupErrors,
  cookieValue,
  googleMode,
  OAUTH_COOKIE,
  readSession,
  requireStaff,
  SESSION_COOKIE,
  setPrivateCookie,
} from "../../../../lib/access";
import {
  beginGoogleFlow,
  disconnectGoogleSender,
  finishGoogleFlow,
} from "../../../../lib/google-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ action: string }> };

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
function redirect(location: string) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
function setupError() {
  return json(
    {
      error:
        "Google sign-in setup is incomplete. See the connection setup guide.",
    },
    503,
  );
}

export async function GET(request: Request, context: Context) {
  const { action } = await context.params;
  if (action === "session") {
    const identity = await requireStaff(request);
    return json({
      mode: googleMode() ? "google" : "local",
      configured: authSetupErrors().length === 0,
      setup: authSetupErrors(),
      identity: identity instanceof Response ? null : identity,
    });
  }
  if (action !== "signin" && action !== "callback")
    return json({ error: "Not found" }, 404);
  if (authSetupErrors().length) return setupError();
  if (action === "signin") {
    const flow = await beginGoogleFlow("login");
    const response = redirect(flow.url);
    setPrivateCookie(response, OAUTH_COOKIE, flow.transaction, 600);
    return response;
  }
  let response: Response;
  try {
    const url = new URL(request.url);
    const transaction = cookieValue(request, OAUTH_COOKIE);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!transaction || !code || !state || url.searchParams.has("error"))
      throw new Error("OAuth callback was not approved");
    const result = await finishGoogleFlow(request, transaction, code, state);
    response = redirect(
      `${appOrigin()}/${result.connected ? "?view=settings&connection=connected" : ""}`,
    );
    if (result.session)
      setPrivateCookie(response, SESSION_COOKIE, result.session, 8 * 60 * 60);
  } catch {
    const session = await readSession(request);
    response = redirect(
      `${appOrigin()}${session ? "/?view=settings&connection=failed" : "/login?error=oauth"}`,
    );
  }
  setPrivateCookie(response, OAUTH_COOKIE, "", 0);
  return response;
}

export async function POST(request: Request, context: Context) {
  const { action } = await context.params;
  if (action === "logout") {
    try {
      if (request.headers.get("origin") !== appOrigin())
        return json({ error: "Same-origin request required" }, 403);
    } catch {
      return setupError();
    }
    const response = redirect(`${appOrigin()}/login`);
    setPrivateCookie(response, SESSION_COOKIE, "", 0);
    setPrivateCookie(response, OAUTH_COOKIE, "", 0);
    return response;
  }
  if (action !== "connect" && action !== "disconnect")
    return json({ error: "Not found" }, 404);
  if (authSetupErrors().length) return setupError();
  const actor = await requireStaff(request, "admin");
  if (actor instanceof Response) return actor;
  try {
    if (action === "connect") {
      const flow = await beginGoogleFlow("mailbox", actor);
      const response = redirect(flow.url);
      setPrivateCookie(response, OAUTH_COOKIE, flow.transaction, 600);
      return response;
    }
    const revoked = await disconnectGoogleSender();
    return json({
      disconnected: true,
      revoked,
      warning: revoked
        ? null
        : "Disconnected here. Google could not confirm revocation; remove the app from your Google account permissions.",
    });
  } catch {
    return json(
      {
        error:
          "Could not update the Google connection. Check configuration and secret access.",
      },
      500,
    );
  }
}
