"use client";

import { useState } from "react";
import type { ClipView } from "./product-data/types";
import { Notice } from "./product-ui";

const waveform = [30, 52, 71, 44, 80, 36, 62, 88, 54, 42, 73, 91, 61, 47, 67, 39, 76, 58, 84, 49, 66, 93, 57, 40, 72, 51, 86, 45, 63, 78, 55, 90, 43, 69, 82, 48, 74, 60, 87, 50];

export function ClipsEditor({ initial }: { initial: ClipView }) {
  const [start, setStart] = useState(initial.startSeconds);
  const [end, setEnd] = useState(initial.endSeconds);
  const duration = Math.max(0, end - start);
  const invalid = start < 0 || end > initial.durationSeconds || end <= start || duration > initial.destinationLimitSeconds;

  function nudge(which: "start" | "end", amount: number) {
    if (which === "start") setStart((value) => Math.max(0, Math.min(end - 1, value + amount)));
    else setEnd((value) => Math.min(initial.durationSeconds, Math.max(start + 1, value + amount)));
  }

  return (
    <div className="editor-layout">
      <div className="stack">
        <section className="surface"><div className="surface-header"><div><h2>Preview</h2><p>{initial.sourceTitle}</p></div><span className="mono">06:52</span></div><div className="preview-media" style={{ aspectRatio: "16 / 9" }}>Video preview<br /><span className="mono">{start.toFixed(1)}s – {end.toFixed(1)}s</span></div></section>
        <section className="timeline-editor" aria-label="Clip timeline">
          <div className="waveform" aria-hidden="true">{waveform.map((height, index) => <span key={index} style={{ "--wave": `${height}%` } as React.CSSProperties} />)}</div>
          <div className="range-stack"><label className="sr-only" htmlFor="clip-start-range">Clip start</label><input id="clip-start-range" max={initial.durationSeconds - 1} min="0" onChange={(event) => setStart(Math.min(Number(event.target.value), end - 1))} type="range" value={start} /><label className="sr-only" htmlFor="clip-end-range">Clip end</label><input id="clip-end-range" max={initial.durationSeconds} min="1" onChange={(event) => setEnd(Math.max(Number(event.target.value), start + 1))} type="range" value={end} /></div>
        </section>
        <section className="surface"><div className="surface-header"><div><h2>Exact timing</h2><p>Numeric fields and nudge buttons are the complete keyboard fallback.</p></div></div><div className="surface-body form-grid"><div className="form-field"><label htmlFor="clip-start">Start · seconds</label><input aria-invalid={invalid} className="input mono" id="clip-start" max={end - 1} min="0" onChange={(event) => setStart(Number(event.target.value))} step="0.1" type="number" value={start} /><div className="button-row"><button className="button" onClick={() => nudge("start", -0.1)} type="button">−0.1s</button><button className="button" onClick={() => nudge("start", 0.1)} type="button">+0.1s</button></div></div><div className="form-field"><label htmlFor="clip-end">End · seconds</label><input aria-invalid={invalid} className="input mono" id="clip-end" max={initial.durationSeconds} min={start + 1} onChange={(event) => setEnd(Number(event.target.value))} step="0.1" type="number" value={end} /><div className="button-row"><button className="button" onClick={() => nudge("end", -0.1)} type="button">−0.1s</button><button className="button" onClick={() => nudge("end", 0.1)} type="button">+0.1s</button></div></div></div></section>
      </div>
      <aside className="panel sticky-review"><div className="panel-header"><div><h2>Clip output</h2><p>{initial.label}</p></div></div><div className="panel-body stack"><dl className="review-list"><div><dt>Start</dt><dd className="mono">{start.toFixed(1)}s</dd></div><div><dt>End</dt><dd className="mono">{end.toFixed(1)}s</dd></div><div><dt>Duration</dt><dd className="mono">{duration.toFixed(1)}s</dd></div><div><dt>Limit</dt><dd className="mono">{initial.destinationLimitSeconds}s</dd></div></dl>{invalid ? <Notice tone="danger" title="Timing is not valid">End must follow start, stay inside the source, and fit the 90-second destination limit.</Notice> : <Notice title="Timing fits selected destinations">The synchronized handles and fields describe the same validated interval.</Notice>}<button className="button button-primary" disabled={invalid} type="button">Save clip draft</button></div></aside>
    </div>
  );
}
