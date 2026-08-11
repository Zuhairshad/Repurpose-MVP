"use client";

import { useState } from "react";
import type { ConnectionView, ContentView } from "./product-data/types";
import { Notice, ProviderMark } from "./product-ui";

export function ContentEditor({ content, connections }: { content: ContentView; connections: readonly ConnectionView[] }) {
  const [caption, setCaption] = useState(content.caption);
  const [timing, setTiming] = useState<"now" | "schedule">("schedule");
  const [saved, setSaved] = useState(false);
  const instagram = connections.find((item) => item.provider === "instagram");
  const facebook = connections.find((item) => item.provider === "facebook");
  const tiktok = connections.find((item) => item.provider === "tiktok");

  return (
    <div className="editor-layout">
      <form className="stack" onSubmit={(event) => { event.preventDefault(); setSaved(true); }}>
        <section className="surface">
          <div className="surface-header"><div><h2>Base post</h2><p>Shared copy is the starting point for every destination.</p></div></div>
          <div className="surface-body form-grid">
            <div className="form-field full"><label htmlFor="post-title">Title</label><input className="input" defaultValue={content.title} id="post-title" /></div>
            <div className="form-field full"><label htmlFor="post-caption">Caption or description</label><textarea className="textarea" id="post-caption" maxLength={2200} onChange={(event) => setCaption(event.target.value)} value={caption} /><p className="field-help"><span className="mono">{caption.length}/2,200</span> characters for the narrowest selected destination.</p></div>
            <div className="form-field"><label htmlFor="post-hashtags">Hashtags</label><input className="input" defaultValue="#fieldnotes #contentdesign" id="post-hashtags" /></div>
            <div className="form-field"><label htmlFor="post-mentions">Mentions</label><input className="input" id="post-mentions" placeholder="@account" /></div>
            <div className="form-field full"><label htmlFor="first-comment">First comment</label><textarea className="textarea" id="first-comment" placeholder="Shown only for verified destinations that support first comments." /></div>
            <div className="form-field"><label htmlFor="cover">Cover or thumbnail</label><input accept="image/*" className="input" id="cover" type="file" /></div>
          </div>
        </section>
        <section className="surface">
          <div className="surface-header"><div><h2>Timing</h2><p>Scheduling is preserved per destination and timezone.</p></div></div>
          <div className="surface-body stack">
            <div className="choice-grid"><label className="choice"><input checked={timing === "now"} name="timing" onChange={() => setTiming("now")} type="radio" /><strong>Publish now</strong><span>Blocked while publishing mode is disabled.</span></label><label className="choice"><input checked={timing === "schedule"} name="timing" onChange={() => setTiming("schedule")} type="radio" /><strong>Schedule</strong><span>Save a server-local scheduled publication.</span></label></div>
            {timing === "schedule" ? <div className="form-grid"><div className="form-field"><label htmlFor="publish-date">Date</label><input className="input" defaultValue="2026-08-13" id="publish-date" type="date" /></div><div className="form-field"><label htmlFor="publish-time">Time · Asia/Karachi</label><input className="input" defaultValue="17:30" id="publish-time" type="time" /></div></div> : null}
          </div>
        </section>
        <section className="surface">
          <div className="surface-header"><div><h2>Per-destination controls</h2><p>Overrides are labelled and never change the base post silently.</p></div></div>
          {instagram ? <details className="disclosure"><summary>Instagram · {instagram.handle}</summary><div className="disclosure-body form-grid"><div className="form-field full"><label htmlFor="ig-caption">Instagram caption override</label><textarea className="textarea" id="ig-caption" placeholder="Leave blank to use the base caption." /></div>{instagram.capabilities.includes("Reels") ? <label className="check-row"><input type="checkbox" /><div><strong>Trial Reel</strong><span>Visible because this account reports Reel capability.</span></div></label> : null}</div></details> : null}
          {tiktok ? <details className="disclosure"><summary>TikTok · {tiktok.handle}</summary><div className="disclosure-body form-grid"><div className="form-field"><label htmlFor="tt-privacy">Privacy</label><select className="select" defaultValue="self_only" id="tt-privacy"><option value="self_only">Only me</option><option value="mutual_follow_friends">Friends</option><option value="public_to_everyone">Public</option></select></div><div className="form-field"><label htmlFor="tt-commercial">Commercial content</label><select className="select" defaultValue="none" id="tt-commercial"><option value="none">Not commercial</option><option value="brand">Your brand</option><option value="branded">Branded content</option></select></div>{["Comments", "Duet", "Stitch"].filter((capability) => tiktok.capabilities.includes(capability)).map((capability) => <label className="check-row" key={capability}><input defaultChecked={capability === "Comments"} type="checkbox" /><div><strong>Allow {capability.toLowerCase()}</strong><span>Supported by this verified account and video.</span></div></label>)}</div></details> : null}
          {facebook ? <details className="disclosure"><summary>Facebook · {facebook.handle}</summary><div className="disclosure-body form-grid"><div className="form-field"><label htmlFor="fb-placement-post">Placement</label><select className="select" id="fb-placement-post"><option>Feed</option><option>Reel</option></select></div><Notice tone="warning" title="Permission-limited">Page engagement permission is missing. Publishing validation may block this destination.</Notice></div></details> : null}
        </section>
        {saved ? <Notice title="Draft saved locally">No provider request was sent. The future product mutation endpoint is still pending shared contracts.</Notice> : null}
        <div className="button-row"><button className="button" type="submit">Save draft</button><button aria-disabled="true" className="button button-primary" disabled type="button">{timing === "now" ? "Publish now" : "Schedule publication"}</button></div>
      </form>
      <aside className="preview-card sticky-review" aria-label="Destination preview">
        <div className="preview-media">Validated {content.mediaKind} preview<br />{content.durationSeconds ? `${content.durationSeconds} seconds` : "Source aspect ratio preserved"}</div>
        <div className="preview-copy"><ProviderMark provider="instagram" /><strong style={{ display: "block", marginTop: 10 }}>@studio.kestrel</strong><p>{caption}</p></div>
      </aside>
    </div>
  );
}
