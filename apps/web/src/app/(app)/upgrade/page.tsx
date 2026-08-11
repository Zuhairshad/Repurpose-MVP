import Link from "next/link";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/product-ui";

export const dynamic = "force-dynamic";

const plans = [
  {
    id: "trial",
    name: "Trial",
    price: "Free",
    tag: "Current",
    features: ["3 connections", "25 publishes / month", "1 workflow", "Community help"],
  },
  {
    id: "starter",
    name: "Starter",
    price: "$29/mo",
    tag: null,
    features: ["10 connections", "500 publishes / month", "5 workflows", "Email support"],
  },
  {
    id: "pro",
    name: "Pro",
    price: "$79/mo",
    tag: "Most popular",
    features: ["Unlimited connections", "5,000 publishes / month", "Unlimited workflows", "Priority support"],
  },
  {
    id: "agency",
    name: "Agency",
    price: "Contact",
    tag: null,
    features: ["Multiple workspaces", "Custom limits", "SSO & audit log", "Named contact"],
  },
];

export default function UpgradePage() {
  return (
    <div className="page-frame">
      <PageHeader
        eyebrow="Plans"
        title="Upgrade your workspace"
        description="Pick a plan that fits how much you publish. Every plan enforces limits server-side; nothing goes out over your quota."
      />
      <div className="metric-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {plans.map((plan) => (
          <div className="surface" key={plan.id} style={{ padding: 24, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <strong style={{ fontSize: 16, fontWeight: 600 }}>{plan.name}</strong>
              {plan.tag ? <span className="eyebrow" style={{ color: "var(--rp-accent)" }}>{plan.tag}</span> : null}
            </div>
            <div style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.02em" }}>{plan.price}</div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
              {plan.features.map((feature) => (
                <li key={feature} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--rp-body)" }}>
                  <Icon name="check" width="14" />
                  {feature}
                </li>
              ))}
            </ul>
            <Link className={plan.tag === "Most popular" ? "button button-primary" : "button"} href="/settings/profile" style={{ marginTop: "auto" }}>
              {plan.tag === "Current" ? "Current plan" : "Choose plan"}
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
