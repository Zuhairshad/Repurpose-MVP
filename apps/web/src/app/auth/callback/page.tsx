import { getProductDataSource } from "@repurpose/config";
import Link from "next/link";

const callbackStates = {
  waiting: { title: "Finishing sign in", detail: "We are verifying the callback before returning you to the workspace.", action: null },
  success: { title: "Identity verified", detail: "The provider returned a valid authorization response. Continue to your workspace.", action: "Continue" },
  cancelled: { title: "Authorization cancelled", detail: "No connection was created. You can retry without changing existing accounts.", action: "Try again" },
  invalid: { title: "This callback is no longer valid", detail: "The state may be expired or incomplete. Start a fresh sign-in attempt; no token details are shown here.", action: "Start again" },
} as const;

export default async function CallbackPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const mockEnabled = getProductDataSource() === "mock";
  const key = mockEnabled && (state === "success" || state === "cancelled" || state === "invalid") ? state : "waiting";
  const current = callbackStates[key];
  return (
    <div className="auth-form" aria-live="polite">
      <div className="eyebrow">Secure callback</div>
      <h1 className="auth-title">{current.title}</h1>
      <p className="auth-description">{current.detail}</p>
      {current.action ? <Link className="button button-primary" href={key === "success" ? "/overview" : "/auth/sign-in"}>{current.action}</Link> : <div className="status status-info"><span className="status-dot" />Waiting for provider response</div>}
    </div>
  );
}
