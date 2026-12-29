"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Church,
  CircleAlert,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import type { StaffIdentity } from "../lib/access";

type SessionStatus = {
  mode: "local" | "google";
  configured: boolean;
  identity: StaffIdentity | null;
  setup: string[];
};

export function Login() {
  const [status, setStatus] = useState<SessionStatus>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("error"))
      setError(
        "Google sign-in was not completed. Use an approved staff account and try again.",
      );
    const controller = new AbortController();
    fetch("/api/auth/session", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Could not load Google sign-in status.");
        setStatus(await response.json());
      })
      .catch((failure: Error) => {
        if (failure.name !== "AbortError")
          setError(
            "Could not load Google sign-in status. Reload this page to try again.",
          );
      });
    return () => controller.abort();
  }, []);
  return (
    <main className="login-page">
      <img
        className="login-image"
        src="/church.jpg"
        alt="Stained-glass windows inside a church"
      />
      <div className="login-shade" />
      <section className="login-content" aria-label="Staff sign-in">
        <div className="login-mark">
          <Church size={32} strokeWidth={1.4} />
        </div>
        <p className="login-eyebrow">CHURCH OFFICE</p>
        <h1>
          Church
          <br />
          Communications
        </h1>
        <p className="login-subtitle">Staff sign-in</p>
        {error && (
          <div className="login-alert" role="alert">
            <CircleAlert size={18} />
            <span>{error}</span>
          </div>
        )}
        {!status && !error && (
          <LoaderCircle className="spin" aria-label="Loading sign-in" />
        )}
        {status?.configured ? (
          <a className="button login-button" href="/api/auth/signin">
            Continue with Google
            <ArrowRight size={17} />
          </a>
        ) : (
          <button className="button login-button" disabled>
            Continue with Google
            <ArrowRight size={17} />
          </button>
        )}
        {status && !status.configured && (
          <div className="login-setup" role="status">
            <strong>Google setup pending</strong>
            <ul>
              {status.setup.map((item) => (
                <li key={item}>
                  <code>{item}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
        {status?.mode === "local" && status.identity && (
          <a className="login-local" href="/">
            Local workspace
            <ArrowRight size={14} />
          </a>
        )}
        {status?.mode === "google" && status.identity && (
          <a className="login-local" href="/">
            Continue as {status.identity.email}
            <ArrowRight size={14} />
          </a>
        )}
        <p className="login-security">
          <ShieldCheck size={15} />
          Approved church staff only
        </p>
      </section>
    </main>
  );
}
