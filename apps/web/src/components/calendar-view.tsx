"use client";

import { useState } from "react";
import type { CalendarEventView } from "./product-data/types";
import { Notice, Status } from "./product-ui";
import { formatStatus, publicationTone } from "./format";

const days = ["10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23"];
const views = ["month", "week", "day"] as const;

export function CalendarView({ events }: { events: readonly CalendarEventView[] }) {
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [selected, setSelected] = useState<CalendarEventView | null>(events[0] ?? null);

  function moveView(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % views.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + views.length) % views.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = views.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextView = views[nextIndex];
    if (!nextView) return;
    setView(nextView);
    window.requestAnimationFrame(() => document.getElementById(`calendar-tab-${nextView}`)?.focus());
  }

  return (
    <div className="editor-layout">
      <section className="surface">
        <div className="surface-header"><div><h2>August 2026</h2><p>Asia/Karachi · keyboard date/time form available for every item.</p></div><div className="tabs" role="tablist" aria-label="Calendar view">{views.map((item, index) => <button aria-controls="calendar-view-panel" aria-selected={view === item} className="tab" id={`calendar-tab-${item}`} key={item} onClick={() => setView(item)} onKeyDown={(event) => moveView(event, index)} role="tab" tabIndex={view === item ? 0 : -1} type="button">{formatStatus(item)}</button>)}</div></div>
        <div aria-labelledby={`calendar-tab-${view}`} id="calendar-view-panel" role="tabpanel">
          {view === "month" ? <div className="calendar-grid" aria-label="August 2026 scheduled publications">{days.map((day) => { const dayEvents = events.filter((event) => event.date.endsWith(`-${day}`)); return <div className="calendar-day" key={day}><time dateTime={`2026-08-${day}`}>Aug {day}</time>{dayEvents.map((event) => <button className="calendar-event" key={event.id} onClick={() => setSelected(event)} type="button">{event.time} · {event.title}</button>)}</div>; })}</div> : <div className="surface-body stack">{events.slice(0, view === "day" ? 1 : events.length).map((event) => <button className="data-row" key={event.id} onClick={() => setSelected(event)} style={{ border: "1px solid var(--rp-border)", background: "var(--rp-surface)", textAlign: "left" }} type="button"><div className="row-title"><strong>{event.title}</strong><span>{event.destinations.join(" · ")}</span></div><Status tone={publicationTone(event.status)}>{formatStatus(event.status)}</Status><span className="mono">{event.date} · {event.time}</span></button>)}</div>}
        </div>
      </section>
      <aside className="panel sticky-review" aria-live="polite">
        <div className="panel-header"><div><h2>{selected?.title ?? "Select a publication"}</h2><p>{selected?.destinations.join(" · ") ?? "Choose an item to inspect."}</p></div></div>
        {selected ? <div className="panel-body stack"><Status tone={publicationTone(selected.status)}>{formatStatus(selected.status)}</Status><div className="form-field"><label htmlFor="reschedule-date">Date</label><input className="input" defaultValue={selected.date} id="reschedule-date" type="date" /></div><div className="form-field"><label htmlFor="reschedule-time">Time · Asia/Karachi</label><input className="input" defaultValue={selected.time} id="reschedule-time" type="time" /></div><Notice title="Keyboard-safe rescheduling">Date and time fields are the complete control. Dragging is not required.</Notice><button className="button" type="button">Save draft time</button></div> : null}
      </aside>
    </div>
  );
}
