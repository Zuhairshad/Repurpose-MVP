import Link from "next/link";
import { Icon } from "@/components/icons";
import { marketingPlans } from "@/components/marketing-config";
import { MarketingSectionHeading } from "@/components/marketing-site";

export const metadata = { title: "Pricing", description: "Transparent workspace limits for creators, teams, and agencies.", alternates: { canonical: "/pricing" } };

export default function PricingPage() {
  return <div className="marketing-page"><section className="marketing-page-hero"><span className="marketing-eyebrow">Pricing</span><h1>Simple limits. No pretend billing.</h1><p>Choose the workspace shape that fits your operation. Current pricing is available by conversation while billing infrastructure is being finalized.</p></section><section className="marketing-section pricing-section"><MarketingSectionHeading eyebrow="Workspace plans" title="Start small. See the constraints clearly." /><div className="pricing-grid">{marketingPlans.map((plan, index) => <article className={`pricing-card ${index === 2 ? "is-featured" : ""}`} key={plan.name}>{index === 2 ? <span className="pricing-featured-label">Most flexible</span> : null}<span className="marketing-eyebrow">{plan.name}</span><h2>{plan.price}</h2><p>{plan.description}</p><span className="pricing-cadence">{plan.cadence}</span><Link className={`button ${index === 0 ? "button-primary" : ""}`} href={index === 0 ? "/auth/sign-up" : "/help"}>{index === 0 ? "Start free" : "Talk to us"} <Icon name="arrowRight" width="15" /></Link><ul><li><Icon name="check" width="15" />{plan.accounts}</li><li><Icon name="check" width="15" />{plan.publishes}</li><li><Icon name="check" width="15" />{plan.schedules}</li><li><Icon name="check" width="15" />{plan.team}</li></ul></article>)}</div><p className="pricing-note">Limits are workspace-level guidance, not a claim of live billing. Provider review, permissions, and server-confirmed publish mode still apply.</p></section></div>;
}
