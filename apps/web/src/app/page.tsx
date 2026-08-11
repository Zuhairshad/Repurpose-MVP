import { getPublishMode } from "@repurpose/config";
import { CONTRACTS_VERSION } from "@repurpose/contracts";

export default function HomePage() {
  const mode = getPublishMode();
  return (
    <main style={{ fontFamily: "system-ui", padding: 24, maxWidth: 720 }}>
      <h1>Repurpose MVP</h1>
      <p>Bootstrap gate is live. Product UI belongs to Session C.</p>
      <ul>
        <li>Contracts version: <code>{CONTRACTS_VERSION}</code></li>
        <li>Publish mode: <code>{mode}</code></li>
        <li>Health: <a href="/api/health">/api/health</a></li>
      </ul>
    </main>
  );
}
