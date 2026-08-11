"use client";

import { useMemo, useState } from "react";
import type { TemplateLayerView, TemplateView } from "./product-data/types";
import { Notice } from "./product-ui";
import { formatStatus } from "./format";

export function TemplateEditor({ template }: { template: TemplateView }) {
  const [layers, setLayers] = useState<readonly TemplateLayerView[]>(template.layers);
  const [headline, setHeadline] = useState("One useful idea, routed with care.");
  const [saveScope, setSaveScope] = useState<"workflow" | "post_override">(template.usage);
  const ordered = useMemo(() => [...layers].sort((a, b) => b.zIndex - a.zIndex), [layers]);

  function move(id: string, direction: -1 | 1) {
    setLayers((current) => current.map((layer) => layer.id === id ? { ...layer, zIndex: Math.max(0, layer.zIndex + direction) } : layer));
  }

  return (
    <div className="editor-layout">
      <div className="template-canvas" aria-label={`${template.name} preview, ${template.aspectRatio}`}><div className="canvas-copy"><span>FIELD NOTES / 018</span><strong>{headline}</strong><span>Safe-zone guides are visible in the editor only.</span></div></div>
      <aside className="stack sticky-review">
        <section className="panel"><div className="panel-header"><div><h2>Template document</h2><p>Validated layers only · {template.aspectRatio}</p></div></div><div className="panel-body"><ul className="layer-list">{ordered.map((layer) => <li className="layer-row" key={layer.id}><span className="mono">{layer.zIndex}</span><div><strong>{layer.label}</strong><div className="row-meta">{formatStatus(layer.type)}</div></div><div className="inline-actions"><button aria-label={`Move ${layer.label} backward`} className="icon-button" onClick={() => move(layer.id, -1)} type="button">↓</button><button aria-label={`Move ${layer.label} forward`} className="icon-button" onClick={() => move(layer.id, 1)} type="button">↑</button></div></li>)}</ul></div></section>
        <section className="panel"><div className="panel-header"><div><h2>Selected binding</h2><p>Headline text preview</p></div></div><div className="panel-body stack"><div className="form-field"><label htmlFor="template-headline">Preview value</label><textarea className="textarea" id="template-headline" maxLength={90} onChange={(event) => setHeadline(event.target.value)} value={headline} /><p className="field-help">The document stores the `title` binding, not executable expressions.</p></div><fieldset><legend>Save scope</legend><label className="check-row"><input checked={saveScope === "workflow"} name="save-scope" onChange={() => setSaveScope("workflow")} type="radio" /><div><strong>Workflow template</strong><span>Affects future posts using this template.</span></div></label><label className="check-row"><input checked={saveScope === "post_override"} name="save-scope" onChange={() => setSaveScope("post_override")} type="radio" /><div><strong>One-post override</strong><span>Applies only to the selected publication.</span></div></label></fieldset><Notice title="Safe document model">No arbitrary HTML, CSS, JavaScript, URLs, or executable expressions can be entered.</Notice><button className="button button-primary" type="button">Save {saveScope === "workflow" ? "workflow template" : "one-post override"}</button></div></section>
      </aside>
    </div>
  );
}
