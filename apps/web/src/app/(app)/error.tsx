"use client";

import { Icon } from "@/components/icons";

export default function ProductError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page-frame">
      <div className="error-state" role="alert">
        <Icon name="warning" width="30" />
        <h2>This workspace view could not load</h2>
        <p>The error did not expose credentials or provider details. Try the request again; if it persists, check service health.</p>
        <button className="button button-primary" onClick={reset} type="button">Try again</button>
      </div>
    </div>
  );
}
