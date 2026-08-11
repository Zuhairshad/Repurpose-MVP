"use client";

import { useMemo, useState } from "react";
import { Icon, type IconName } from "./icons";
import { Notice, ProviderLogo, RouteDiagram } from "./product-ui";
import { getWorkflowConflict, type WorkflowAction, type WorkflowDestination } from "./workflow-validation";

type Mode = "automatic" | "scheduled";

interface ProviderOption {
  id: string;
  label: string;
  handle: string;
  mark: string;
  available: boolean;
  canBeSource: boolean;
  canBeDestination: boolean;
}

const providers: readonly ProviderOption[] = [
  { id: "instagram", label: "Instagram", handle: "@studio.kestrel", mark: "IG", available: true, canBeSource: true, canBeDestination: true },
  { id: "facebook", label: "Facebook", handle: "Kestrel Field Notes", mark: "FB", available: true, canBeSource: true, canBeDestination: true },
  { id: "tiktok", label: "TikTok", handle: "@kestrel.team", mark: "TT", available: true, canBeSource: true, canBeDestination: true },
];

const modeCopy: Record<Mode, { title: string; description: string; icon: IconName }> = {
  automatic: {
    title: "Automate new posts",
    description: "Watch a source identity and route each eligible new post to the destination as soon as it clears validation.",
    icon: "bolt",
  },
  scheduled: {
    title: "Repurpose on a schedule",
    description: "Select existing content and hand it to a recurring publishing window. You control cadence and daily volume.",
    icon: "clock",
  },
};

const destinationHandles: Partial<Record<string, string>> = {
  instagram: "Instagram · @studio.kestrel",
  facebook: "Facebook · Kestrel Field Notes",
  tiktok: "TikTok · @kestrel.team",
};

export function WorkflowBuilder({ initialName = "" }: { initialName?: string }) {
  const [view, setView] = useState<"picker" | "configure">("picker");
  const [mode, setMode] = useState<Mode>("automatic");
  const [source, setSource] = useState<string | null>("instagram");
  const [destination, setDestination] = useState<string | null>("facebook");
  const [name, setName] = useState(initialName);
  const [action, setAction] = useState<WorkflowAction>("original");
  const [schedule, setSchedule] = useState<"asap" | "manual" | "recurring">(mode === "automatic" ? "asap" : "recurring");
  const [privacy, setPrivacy] = useState<"self_only" | "mutual_follow_friends" | "public_to_everyone">("self_only");

  const canContinue = source !== null && destination !== null && source !== destination;
  const destinationTyped = (destination ?? "facebook") as WorkflowDestination;
  const conflict = destination ? getWorkflowConflict(destinationTyped, action) : null;
  const activateBlocked = conflict !== null || !canContinue;

  const summaryLine = useMemo(() => {
    if (!source && !destination) return "Pick a source and destination to continue.";
    if (!source) return "Pick a source identity to continue.";
    if (!destination) return "Pick a destination account to continue.";
    if (source === destination) return "Source and destination must differ.";
    const src = providers.find((p) => p.id === source)?.label ?? source;
    const dst = providers.find((p) => p.id === destination)?.label ?? destination;
    return `${src} → ${dst} · ${modeCopy[mode].title.toLowerCase()}`;
  }, [source, destination, mode]);

  if (view === "configure" && source && destination) {
    return (
      <ConfigureView
        action={action}
        conflict={conflict}
        destination={destinationTyped}
        mode={mode}
        name={name}
        onBack={() => setView("picker")}
        onActionChange={setAction}
        onNameChange={setName}
        onPrivacyChange={setPrivacy}
        onScheduleChange={setSchedule}
        privacy={privacy}
        schedule={schedule}
        sourceId={source}
      />
    );
  }

  return (
    <div className="stack">
      <div className="hero-card">
        <div className="hero-badge" aria-hidden="true"><Icon name="workflows" width="20" /></div>
        <div>
          <h2>Build a workflow</h2>
          <p>A workflow watches one source identity and routes eligible content to a validated destination. Publishing stays disabled until the server-confirmed mode allows it — you can safely draft, review, and validate any configuration here.</p>
        </div>
      </div>

      <div>
        <div className="section-heading-row">
          <h3>How should this workflow run?</h3>
          <p>You can change this later.</p>
        </div>
        <div className="mode-grid" role="radiogroup" aria-label="Workflow mode">
          {(["automatic", "scheduled"] as const).map((option) => (
            <button
              aria-pressed={mode === option}
              className="mode-card"
              key={option}
              onClick={() => setMode(option)}
              type="button"
            >
              <div className="mode-icon" aria-hidden="true"><Icon name={modeCopy[option].icon} width="20" /></div>
              <div>
                <strong>{modeCopy[option].title}</strong>
                <span>{modeCopy[option].description}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="section-heading-row">
          <h3>Where should content flow?</h3>
          <p>Pick one source identity and one destination account.</p>
        </div>
        <div className="picker-shell">
          <PickerColumn
            eyebrow="Source"
            heading="Post from"
            emptyPlaceholder="Select the identity that produces the original post."
            role="source"
            selectedId={source}
            onSelect={(id) => {
              setSource(id);
              if (destination === id) setDestination(null);
            }}
          />
          <div className="picker-arrow" aria-hidden="true">
            <div className="picker-arrow-badge"><Icon name="arrowRight" width="18" /></div>
          </div>
          <PickerColumn
            eyebrow="Destination"
            heading="Post to"
            emptyPlaceholder="Select the account that should receive the published post."
            role="destination"
            selectedId={destination}
            excludeId={source}
            onSelect={setDestination}
          />
        </div>
      </div>

      <div className="builder-footer">
        <div className="footer-summary">
          <strong>{canContinue ? "Ready to configure" : "Selection required"}</strong>
          <span>{summaryLine}</span>
        </div>
        <div className="button-row">
          <button className="button" onClick={() => { setSource(null); setDestination(null); }} type="button">Clear</button>
          <button
            aria-disabled={!canContinue}
            className="button button-primary"
            disabled={!canContinue}
            onClick={() => canContinue && setView("configure")}
            type="button"
          >
            Continue to configure
            <Icon name="arrowRight" width="16" />
          </button>
        </div>
      </div>

    </div>
  );

  function PickerColumn({
    eyebrow,
    heading,
    emptyPlaceholder,
    role,
    selectedId,
    excludeId,
    onSelect,
  }: {
    eyebrow: string;
    heading: string;
    emptyPlaceholder: string;
    role: "source" | "destination";
    selectedId: string | null;
    excludeId?: string | null;
    onSelect: (id: string) => void;
  }) {
    return (
      <div className="picker-column">
        <div className="picker-column-header">
          <strong>{heading}</strong>
          <span>{eyebrow}</span>
        </div>
        <div className="provider-grid" role="listbox" aria-label={`${heading} options`}>
          {providers.map((provider) => {
            const compatible = role === "source" ? provider.canBeSource : provider.canBeDestination;
            const disabled = !provider.available || !compatible || provider.id === excludeId;
            const pressed = selectedId === provider.id;
            return (
              <button
                aria-pressed={pressed}
                className="provider-tile"
                disabled={disabled}
                key={provider.id}
                onClick={() => onSelect(provider.id)}
                title={disabled && !provider.available ? "Not yet available" : disabled ? "Cannot use as both source and destination" : undefined}
                type="button"
              >
                <span className={`tile-mark provider-mark provider-${provider.id === "instagram" || provider.id === "facebook" || provider.id === "tiktok" ? provider.id : ""}`}>{provider.id === "instagram" || provider.id === "facebook" || provider.id === "tiktok" ? <ProviderLogo provider={provider.id} /> : provider.mark}</span>
                <span className="tile-copy">
                  <strong>{provider.label}</strong>
                  <span>{provider.available ? provider.handle : "Not yet available"}</span>
                </span>
                <span className="tile-check" aria-hidden="true"><Icon name="check" width="16" /></span>
              </button>
            );
          })}
        </div>
        {!selectedId ? <p className="muted" style={{ fontSize: 12, margin: 0 }}>{emptyPlaceholder}</p> : null}
      </div>
    );
  }
}

function ConfigureView({
  action,
  conflict,
  destination,
  mode,
  name,
  onActionChange,
  onBack,
  onNameChange,
  onPrivacyChange,
  onScheduleChange,
  privacy,
  schedule,
  sourceId,
}: {
  action: WorkflowAction;
  conflict: string | null;
  destination: WorkflowDestination;
  mode: Mode;
  name: string;
  onActionChange: (value: WorkflowAction) => void;
  onBack: () => void;
  onNameChange: (value: string) => void;
  onPrivacyChange: (value: "self_only" | "mutual_follow_friends" | "public_to_everyone") => void;
  onScheduleChange: (value: "asap" | "manual" | "recurring") => void;
  privacy: "self_only" | "mutual_follow_friends" | "public_to_everyone";
  schedule: "asap" | "manual" | "recurring";
  sourceId: string;
}) {
  const sourceLabel = providers.find((p) => p.id === sourceId)?.label ?? sourceId;
  const destinationLabel = destinationHandles[destination] ?? destination;
  const activateBlocked = conflict !== null;

  return (
    <div className="builder-layout">
      <div className="stack">
        <div className="hero-card">
          <div className="hero-badge" aria-hidden="true"><Icon name="workflows" width="20" /></div>
          <div>
            <h2>Configure route</h2>
            <p>{sourceLabel} → {destinationLabel}. Choose action, schedule, and per-destination safety controls.</p>
          </div>
        </div>

        <section className="surface">
          <div className="surface-header"><div><h2>Route details</h2><p>Every choice is explicit — nothing is inferred.</p></div></div>
          <div className="surface-body stack">
            <div className="form-field">
              <label htmlFor="workflow-name">Workflow name</label>
              <input className="input" id="workflow-name" onChange={(event) => onNameChange(event.target.value)} placeholder="e.g. Weekly field notes" value={name} />
              <p className="field-help">Shown in Workflows, Calendar, and Activity.</p>
            </div>

            <fieldset aria-describedby={conflict ? "action-error" : undefined}>
              <legend>What should this route make?</legend>
              <div className="choice-grid">
                {(["original", "template", "clips"] as const).map((option) => (
                  <label className="choice" key={option}>
                    <input
                      aria-invalid={activateBlocked || undefined}
                      checked={action === option}
                      name="action"
                      onChange={() => onActionChange(option)}
                      type="radio"
                    />
                    <strong>{option === "original" ? "Original media" : option === "template" ? "Apply template" : "Create clips"}</strong>
                    <span>
                      {option === "original" && "Publish the validated source asset."}
                      {option === "template" && "Render a validated template document."}
                      {option === "clips" && "Use approved start and end points."}
                    </span>
                  </label>
                ))}
              </div>
              {conflict ? <p className="field-error" id="action-error" role="alert">{conflict}</p> : null}
            </fieldset>

            <fieldset>
              <legend>Publishing schedule</legend>
              <div className="choice-grid">
                {(["manual", "asap", "recurring"] as const).map((option) => (
                  <label className="choice" key={option}>
                    <input checked={schedule === option} name="schedule" onChange={() => onScheduleChange(option)} type="radio" />
                    <strong>{option === "manual" ? "Manual review" : option === "asap" ? "As soon as possible" : "Recurring window"}</strong>
                    <span>
                      {option === "manual" && "Queue a draft and wait for approval."}
                      {option === "asap" && "Publish after validation when mode permits."}
                      {option === "recurring" && "Publish inside a workspace-local window."}
                    </span>
                  </label>
                ))}
              </div>
              {schedule === "recurring" ? (
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <div className="form-field"><label htmlFor="route-time">Time</label><input className="input" defaultValue="17:30" id="route-time" type="time" /></div>
                  <div className="form-field"><label htmlFor="route-zone">Timezone</label><select className="select" defaultValue="Asia/Karachi" id="route-zone"><option>Asia/Karachi</option><option>UTC</option><option>America/New_York</option><option>Europe/London</option></select></div>
                </div>
              ) : null}
            </fieldset>

            {destination === "tiktok" ? (
              <fieldset>
                <legend>TikTok safety controls</legend>
                <div className="form-field">
                  <label htmlFor="tiktok-privacy">Video privacy</label>
                  <select className="select" id="tiktok-privacy" onChange={(event) => onPrivacyChange(event.target.value as typeof privacy)} value={privacy}>
                    <option value="self_only">Only me</option>
                    <option value="mutual_follow_friends">Friends</option>
                    <option value="public_to_everyone">Public</option>
                  </select>
                  <p className="field-help">Required by TikTok's publishing API. Choice is validated on the server.</p>
                </div>
                <label className="check-row"><input defaultChecked type="checkbox" /><div><strong>Allow comments</strong><span>Available for this verified account and video.</span></div></label>
                <label className="check-row"><input type="checkbox" /><div><strong>Allow duet</strong><span>Off by default; consent must be explicit.</span></div></label>
                <label className="check-row"><input type="checkbox" /><div><strong>Commercial content</strong><span>Required when promoting a brand, product, or service.</span></div></label>
              </fieldset>
            ) : destination === "instagram" ? (
              <fieldset>
                <legend>Instagram controls</legend>
                <label className="check-row"><input type="checkbox" /><div><strong>Trial Reel</strong><span>Shown only when the account and media report support.</span></div></label>
                <label className="check-row"><input type="checkbox" /><div><strong>Branded content</strong><span>Use when value was exchanged; partner permissions are checked during validation.</span></div></label>
              </fieldset>
            ) : (
              <fieldset>
                <legend>Facebook placement</legend>
                <div className="form-field">
                  <label htmlFor="fb-placement">Placement</label>
                  <select className="select" defaultValue="feed" id="fb-placement">
                    <option value="feed">Feed</option>
                    <option value="reel">Reel</option>
                  </select>
                </div>
              </fieldset>
            )}

            <RouteDiagram source={sourceLabel} destinations={[destinationLabel]} />

            {activateBlocked ? (
              <Notice tone="danger" title="Route cannot activate">Resolve the action conflict above before saving.</Notice>
            ) : (
              <Notice tone="warning" title="Activation will remain safe">The route can be saved, but outbound publishing is blocked while server mode is disabled.</Notice>
            )}
          </div>
        </section>

        <div className="builder-footer">
          <div className="footer-summary">
            <strong>{name || "Untitled workflow"}</strong>
            <span>{sourceLabel} → {destinationLabel} · {mode === "automatic" ? "Automate new posts" : "Repurpose on a schedule"}</span>
          </div>
          <div className="button-row">
            <button className="button" onClick={onBack} type="button">Back</button>
            <button className="button" type="button">Save draft</button>
            <button aria-disabled={activateBlocked} className="button button-primary" disabled={activateBlocked} type="button">
              Activate workflow
            </button>
          </div>
        </div>
      </div>

      <aside className="panel sticky-review">
        <div className="panel-header"><div><h2>Route summary</h2><p>Specific choices, not inferred defaults.</p></div></div>
        <div className="panel-body">
          <dl className="review-list">
            <div><dt>Mode</dt><dd>{mode === "automatic" ? "Automate new posts" : "Repurpose on a schedule"}</dd></div>
            <div><dt>Source</dt><dd>{sourceLabel}</dd></div>
            <div><dt>Destination</dt><dd>{destinationLabel}</dd></div>
            <div><dt>Action</dt><dd>{action}</dd></div>
            <div><dt>Schedule</dt><dd>{schedule}</dd></div>
            <div><dt>Publish mode</dt><dd>Disabled</dd></div>
          </dl>
        </div>
      </aside>
    </div>
  );
}
