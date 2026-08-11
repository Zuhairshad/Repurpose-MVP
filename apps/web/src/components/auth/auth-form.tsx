"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type AuthKind = "sign-in" | "sign-up" | "recovery" | "reset";
type AuthMessage = { text: string; field: "email" | "password" | null };

const content: Record<AuthKind, { eyebrow: string; title: string; description: string; submit: string }> = {
  "sign-in": { eyebrow: "Welcome back", title: "Sign in", description: "Use the email associated with your workspace.", submit: "Sign in" },
  "sign-up": { eyebrow: "Create a workspace", title: "Start routing content", description: "Set up your account first. Connections and publishing permissions come next.", submit: "Create account" },
  recovery: { eyebrow: "Account recovery", title: "Reset your password", description: "We will send a time-limited recovery link if the address matches an account.", submit: "Send recovery link" },
  reset: { eyebrow: "Choose a new password", title: "Reset password", description: "Use a unique password with at least 12 characters.", submit: "Update password" },
};

export function AuthForm({ kind, returnTo = "/overview" }: { kind: AuthKind; returnTo?: string }) {
  const copy = content[kind];
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState<AuthMessage | null>(null);
  const [pending, setPending] = useState(false);
  const pendingTimer = useRef<number | null>(null);
  const needsEmail = kind !== "reset";
  const needsPassword = kind !== "recovery";
  const messageId = `${kind}-message`;
  const passwordHelpId = `${kind}-password-help`;

  useEffect(() => () => {
    if (pendingTimer.current !== null) window.clearTimeout(pendingTimer.current);
  }, []);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "");
    const password = String(data.get("password") ?? "");
    setMessage(null);
    if (needsEmail && !email.includes("@")) {
      setMessage({ text: "Enter a valid email address.", field: "email" });
      return;
    }
    if (needsPassword && password.length < 12) {
      setMessage({ text: "Password must be at least 12 characters.", field: "password" });
      return;
    }
    setPending(true);
    pendingTimer.current = window.setTimeout(() => {
      setPending(false);
      setMessage({ text: "Authentication actions are not connected yet. Your credentials were not sent or stored.", field: null });
    }, 350);
  }

  return (
    <form className="auth-form" noValidate onSubmit={submit}>
      <input name="returnTo" type="hidden" value={returnTo} />
      <div>
        <div className="eyebrow">{copy.eyebrow}</div>
        <h1 className="auth-title">{copy.title}</h1>
        <p className="auth-description">{copy.description}</p>
      </div>
      {needsEmail ? (
        <div className="form-field">
          <label htmlFor={`${kind}-email`}>Email</label>
          <input
            aria-describedby={message?.field === "email" ? messageId : undefined}
            aria-invalid={message?.field === "email" || undefined}
            autoComplete="email"
            className="input"
            id={`${kind}-email`}
            name="email"
            required
            type="email"
          />
        </div>
      ) : null}
      {needsPassword ? (
        <div className="form-field">
          <label htmlFor={`${kind}-password`}>{kind === "reset" ? "New password" : "Password"}</label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8 }}>
            <input
              aria-describedby={`${passwordHelpId}${message?.field === "password" ? ` ${messageId}` : ""}`}
              aria-invalid={message?.field === "password" || undefined}
              autoComplete={kind === "sign-in" ? "current-password" : "new-password"}
              className="input"
              id={`${kind}-password`}
              name="password"
              required
              type={visible ? "text" : "password"}
            />
            <button aria-pressed={visible} className="button" onClick={() => setVisible((value) => !value)} type="button">{visible ? "Hide" : "Show"}</button>
          </div>
          <p className="field-help" id={passwordHelpId}>At least 12 characters.</p>
        </div>
      ) : null}
      {message ? <div className={`notice ${message.field ? "notice-danger" : "notice-info"}`} id={messageId} role={message.field ? "alert" : "status"}><span aria-hidden="true">i</span><div>{message.text}</div></div> : null}
      <button className="button button-primary" disabled={pending} type="submit">{pending ? "Checking…" : copy.submit}</button>
      <div className="inline-actions muted">
        {kind === "sign-in" ? <><Link className="text-link" href="/auth/recovery">Forgot password?</Link><span>·</span><Link className="text-link" href="/auth/sign-up">Create account</Link></> : null}
        {kind === "sign-up" || kind === "recovery" || kind === "reset" ? <Link className="text-link" href="/auth/sign-in">Back to sign in</Link> : null}
      </div>
    </form>
  );
}
