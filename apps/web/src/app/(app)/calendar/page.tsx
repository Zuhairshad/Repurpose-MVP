import { CalendarView } from "@/components/calendar-view";
import { readProductData } from "@/components/product-data/client.server";
import { DataUnavailable, EmptyState, PageHeader } from "@/components/product-ui";

export default async function CalendarPage() {
  const result = await readProductData((client) => client.listSchedule());
  return <div className="page-frame"><PageHeader eyebrow="Scheduled publications" title="Calendar" description="Month, week, and day views share one schedule; every reschedule works without drag-and-drop." />{!result.ok ? <DataUnavailable /> : result.data.length === 0 ? <EmptyState action="Review content" description="Scheduled and queued destination publications will appear here." href="/content" title="Nothing is scheduled" /> : <CalendarView events={result.data} />}</div>;
}
