"use client";

import { useMemo, useState } from "react";
import { ClipsEditor } from "./clips-editor";
import { Icon } from "./icons";
import { ProviderLogo } from "./product-ui";
import type { ClipView } from "./product-data/types";

interface SourceVideoOption {
  id: string;
  title: string;
  origin: string;
  durationSeconds: number;
  mark: string;
}

interface DestinationOption {
  id: "instagram" | "facebook" | "tiktok";
  label: string;
  handle: string;
  mark: string;
  limitSeconds: number;
}

const destinations: readonly DestinationOption[] = [
  { id: "instagram", label: "Instagram", handle: "Reels · up to 90s", mark: "IG", limitSeconds: 90 },
  { id: "tiktok", label: "TikTok", handle: "Video · up to 180s", mark: "TT", limitSeconds: 180 },
  { id: "facebook", label: "Facebook", handle: "Reels · up to 90s", mark: "FB", limitSeconds: 90 },
];

export function ClipsPicker({ sources, initialClip }: { sources: readonly SourceVideoOption[]; initialClip?: ClipView }) {
  const [view, setView] = useState<"picker" | "editor">("picker");
  const [sourceId, setSourceId] = useState<string | null>(sources[0]?.id ?? null);
  const [destinationIds, setDestinationIds] = useState<ReadonlyArray<DestinationOption["id"]>>(["instagram"]);

  const selectedSource = useMemo(() => sources.find((s) => s.id === sourceId) ?? null, [sources, sourceId]);
  const limit = useMemo(() => {
    if (destinationIds.length === 0) return 90;
    return destinationIds.reduce((acc, id) => {
      const destination = destinations.find((d) => d.id === id);
      return destination ? Math.min(acc, destination.limitSeconds) : acc;
    }, Number.POSITIVE_INFINITY);
  }, [destinationIds]);

  const canContinue = selectedSource !== null && destinationIds.length > 0;

  const editorClip: ClipView | null = useMemo(() => {
    if (!selectedSource) return null;
    if (initialClip && initialClip.sourceTitle === selectedSource.title) {
      return { ...initialClip, destinationLimitSeconds: limit };
    }
    const suggestedEnd = Math.min(selectedSource.durationSeconds, Math.max(10, Math.floor(limit / 2)));
    return {
      id: `draft_${selectedSource.id}`,
      label: `Draft clip · ${selectedSource.title}`,
      sourceTitle: selectedSource.title,
      startSeconds: 0,
      endSeconds: suggestedEnd,
      durationSeconds: selectedSource.durationSeconds,
      destinationLimitSeconds: limit,
    };
  }, [selectedSource, initialClip, limit]);

  const summaryLine = (() => {
    if (!selectedSource && destinationIds.length === 0) return "Pick a source video and at least one destination.";
    if (!selectedSource) return "Pick a source video to continue.";
    if (destinationIds.length === 0) return "Pick at least one destination.";
    const dstLabels = destinationIds
      .map((id) => destinations.find((d) => d.id === id)?.label ?? id)
      .join(", ");
    return `${selectedSource.title} → ${dstLabels} · ${limit}s ceiling`;
  })();

  if (view === "editor" && editorClip) {
    return (
      <div className="stack">
        <div className="builder-footer">
          <div className="footer-summary">
            <strong>Editing clip</strong>
            <span>{summaryLine}</span>
          </div>
          <div className="button-row">
            <button className="button" onClick={() => setView("picker")} type="button">Back to picker</button>
          </div>
        </div>
        <ClipsEditor initial={editorClip} />
      </div>
    );
  }

  function toggleDestination(id: DestinationOption["id"]) {
    setDestinationIds((current) =>
      current.includes(id) ? current.filter((d) => d !== id) : [...current, id],
    );
  }

  return (
    <div className="stack">
      <div className="hero-card">
        <div className="hero-badge" aria-hidden="true"><Icon name="clips" width="20" /></div>
        <div>
          <h2>Create a clip</h2>
          <p>Pick one source video and the destinations you want to publish to. The editor will apply the shortest destination limit so the clip fits every selected platform.</p>
        </div>
      </div>

      <div>
        <div className="section-heading-row">
          <h3>Where should the clip come from?</h3>
          <p>One source video per clip.</p>
        </div>
        <div className="picker-shell">
          <div className="picker-column">
            <div className="picker-column-header">
              <strong>Source video</strong>
              <span>Pick one</span>
            </div>
            <div className="provider-grid" role="listbox" aria-label="Source video options">
              {sources.length === 0 ? (
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  No source videos are available yet. Add one from Content to start clipping.
                </p>
              ) : sources.map((source) => {
                const pressed = sourceId === source.id;
                return (
                  <button
                    aria-pressed={pressed}
                    className="provider-tile"
                    key={source.id}
                    onClick={() => setSourceId(source.id)}
                    type="button"
                  >
                    <span className="tile-mark">{source.mark}</span>
                    <span className="tile-copy">
                      <strong>{source.title}</strong>
                      <span>{source.origin} · {formatDuration(source.durationSeconds)}</span>
                    </span>
                    <span className="tile-check" aria-hidden="true"><Icon name="check" width="16" /></span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="picker-arrow" aria-hidden="true">
            <div className="picker-arrow-badge"><Icon name="arrowRight" width="18" /></div>
          </div>
          <div className="picker-column">
            <div className="picker-column-header">
              <strong>Post to</strong>
              <span>Pick one or more</span>
            </div>
            <div className="provider-grid" role="listbox" aria-label="Destination options" aria-multiselectable="true">
              {destinations.map((destination) => {
                const pressed = destinationIds.includes(destination.id);
                return (
                  <button
                    aria-pressed={pressed}
                    className="provider-tile"
                    key={destination.id}
                    onClick={() => toggleDestination(destination.id)}
                    type="button"
                  >
                    <span className={`tile-mark provider-mark provider-${destination.id}`}><ProviderLogo provider={destination.id} /></span>
                    <span className="tile-copy">
                      <strong>{destination.label}</strong>
                      <span>{destination.handle}</span>
                    </span>
                    <span className="tile-check" aria-hidden="true"><Icon name="check" width="16" /></span>
                  </button>
                );
              })}
            </div>
            {destinationIds.length === 0 ? (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>Select at least one destination.</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="builder-footer">
        <div className="footer-summary">
          <strong>{canContinue ? "Ready to set clip boundaries" : "Selection required"}</strong>
          <span>{summaryLine}</span>
        </div>
        <div className="button-row">
          <button
            className="button"
            onClick={() => { setSourceId(null); setDestinationIds([]); }}
            type="button"
          >
            Clear
          </button>
          <button
            aria-disabled={!canContinue}
            className="button button-primary"
            disabled={!canContinue}
            onClick={() => canContinue && setView("editor")}
            type="button"
          >
            Continue to editor
            <Icon name="arrowRight" width="16" />
          </button>
        </div>
      </div>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}
