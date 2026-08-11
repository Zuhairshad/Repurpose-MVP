"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";
import { Notice } from "./product-ui";

const steps = ["Workspace", "Connection", "First route", "Review"] as const;

export function OnboardingFlow() {
  const [step, setStep] = useState(0);
  const [connected, setConnected] = useState(false);
  const canContinue = step !== 1 || connected;
  const furthestStep = connected ? steps.length - 1 : 1;

  function toggleConnection() {
    if (connected) setStep((currentStep) => Math.min(currentStep, 1));
    setConnected(!connected);
  }

  return (
    <div className="builder-layout">
      <section className="surface">
        <div className="builder-stepper" aria-label="Onboarding progress">
          {steps.map((label, index) => <button aria-current={index === step ? "step" : undefined} className="builder-step" disabled={index > furthestStep} key={label} onClick={() => setStep(index)} type="button"><span>0{index + 1}</span><strong>{label}</strong></button>)}
        </div>
        <div className="surface-body">
          {step === 0 ? <div className="stack"><div><div className="eyebrow">Step 1</div><h2>Confirm your workspace</h2><p className="muted">Connections, workflows, content, and usage stay scoped to this workspace.</p></div><div className="form-field"><label htmlFor="workspace-name">Workspace name</label><input className="input" defaultValue="Studio Kestrel" id="workspace-name" /></div></div> : null}
          {step === 1 ? <div className="stack"><div><div className="eyebrow">Step 2</div><h2>Connect one exact source identity</h2><p className="muted">Authorization is not available in this UI branch. The button records no credentials and makes no provider request.</p></div><button aria-pressed={connected} className="button" onClick={toggleConnection} type="button"><Icon name={connected ? "check" : "connections"} width="16" />{connected ? "Instagram source selected" : "Select development source"}</button>{!connected ? <Notice title="Connection required">Choose a source before continuing. You can still exit to an honest empty overview.</Notice> : null}</div> : null}
          {step === 2 ? <div className="stack"><div><div className="eyebrow">Step 3</div><h2>Name the first route</h2><p className="muted">Start with a manual-review route. You can add account-specific controls after capabilities are verified.</p></div><div className="form-field"><label htmlFor="route-name">Workflow name</label><input className="input" defaultValue="Weekly field notes" id="route-name" /></div><label className="check-row"><input defaultChecked type="checkbox" /><div><strong>Require manual review</strong><span>Nothing publishes automatically until you remove this safeguard.</span></div></label></div> : null}
          {step === 3 ? <div className="stack"><div><div className="eyebrow">Step 4</div><h2>Review before activation</h2><p className="muted">The route stays a draft because publishing is disabled and no OAuth connection was created.</p></div><Notice tone="warning" title="Draft only">Activation remains blocked until a server-confirmed identity, permission set, and publishing mode are available.</Notice></div> : null}
        </div>
        <div className="surface-header" style={{ borderBottom: 0, borderTop: "1px solid var(--rp-border)" }}>
          <button className="button" disabled={step === 0} onClick={() => setStep((value) => Math.max(0, value - 1))} type="button">Back</button>
          {step < steps.length - 1 ? <button className="button button-primary" disabled={!canContinue} onClick={() => setStep((value) => Math.min(steps.length - 1, value + 1))} type="button">Continue</button> : <Link className="button button-primary" href="/overview">Save draft and open overview</Link>}
        </div>
      </section>
      <aside className="panel sticky-review">
        <div className="panel-header"><div><h2>Setup record</h2><p>Only confirmed work appears here.</p></div></div>
        <div className="panel-body"><dl className="review-list"><div><dt>Workspace</dt><dd>Studio Kestrel</dd></div><div><dt>Connection</dt><dd>{connected ? "Development source selected" : "Not connected"}</dd></div><div><dt>Route</dt><dd>{step >= 2 ? "Weekly field notes · draft" : "Not created"}</dd></div><div><dt>Publishing</dt><dd>Disabled</dd></div></dl></div>
      </aside>
    </div>
  );
}
