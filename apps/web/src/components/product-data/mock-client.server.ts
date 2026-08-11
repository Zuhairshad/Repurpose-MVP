import type {
  ActivityView,
  AdminView,
  CalendarEventView,
  ClipView,
  ConnectionView,
  ContentView,
  ProductDataClient,
  SessionView,
  SecurityView,
  TemplateView,
  TeamMemberView,
  PrivacyView,
  UsageView,
  WorkflowView,
} from "./types";
import { parseTemplateDocument } from "../template-document";

const session: SessionView = {
  workspaceName: "Studio Kestrel",
  memberName: "Shad Khan",
  email: "shad@studiokestrel.test",
  role: "owner",
  publishMode: "disabled",
};

const connections: readonly ConnectionView[] = [
  { id: "conn_ig_studio", provider: "instagram", handle: "@studio.kestrel", displayName: "Studio Kestrel", identityType: "Instagram business", health: "healthy", detail: "All requested publishing permissions are available.", action: "Manage", lastVerifiedAt: "2026-08-11T03:40:00.000Z", capabilities: ["Feed", "Reels", "Stories", "First comment"] },
  { id: "conn_fb_page", provider: "facebook", handle: "Kestrel Field Notes", displayName: "Kestrel Field Notes", identityType: "Facebook page", health: "permission_limited", detail: "Reels publishing is available; page engagement permission is missing.", action: "Review permission", lastVerifiedAt: "2026-08-11T03:38:00.000Z", capabilities: ["Feed", "Reels"] },
  { id: "conn_tt_team", provider: "tiktok", handle: "@kestrel.team", displayName: "Kestrel Team", identityType: "TikTok creator", health: "expiring", detail: "Authorization expires in 6 days. Reconnect before scheduled posts run.", action: "Reconnect", lastVerifiedAt: "2026-08-10T22:18:00.000Z", capabilities: ["Video", "Comments", "Duet", "Stitch"] },
  { id: "conn_ig_wrong", provider: "instagram", handle: "@kestrel.personal", displayName: "Kestrel Personal", identityType: "Instagram identity", health: "wrong_identity", detail: "The provider returned a personal identity instead of the expected studio business account.", action: "Choose identity", lastVerifiedAt: "2026-08-10T20:04:00.000Z", capabilities: [] },
  { id: "conn_fb_expired", provider: "facebook", handle: "Kestrel Archive", displayName: "Kestrel Archive", identityType: "Facebook page", health: "expired", detail: "Authorization expired before the last scheduled verification.", action: "Reconnect", lastVerifiedAt: "2026-08-08T07:30:00.000Z", capabilities: [] },
  { id: "conn_tt_revoked", provider: "tiktok", handle: "@kestrel.archive", displayName: "Kestrel Archive", identityType: "TikTok creator", health: "revoked", detail: "Provider access was revoked. Scheduled destinations are paused.", action: "Remove or reconnect", lastVerifiedAt: "2026-08-07T14:15:00.000Z", capabilities: [] },
];

const workflows: readonly WorkflowView[] = [
  { id: "wf_weekly", name: "Weekly field notes", health: "active", source: "Instagram · @studio.kestrel", destinations: ["Facebook · Kestrel Field Notes", "TikTok · @kestrel.team"], action: "original", schedule: "15 minutes after source publish", lastSyncAt: "2026-08-11T03:42:00.000Z", nextPublishAt: "2026-08-12T09:30:00.000Z", detail: "Video and carousel posts from the primary studio account." },
  { id: "wf_launch_clips", name: "Launch interview clips", health: "degraded", source: "Manual uploads", destinations: ["Instagram · @studio.kestrel", "TikTok · @kestrel.team"], action: "clips", schedule: "Weekdays at 17:30 PKT", lastSyncAt: "2026-08-11T03:19:00.000Z", nextPublishAt: "2026-08-11T12:30:00.000Z", detail: "TikTok authorization expires before the final scheduled clip." },
  { id: "wf_archive", name: "Archive recirculation", health: "paused", source: "Instagram · @studio.kestrel", destinations: ["Facebook · Kestrel Field Notes"], action: "template", schedule: "Manual review", lastSyncAt: "2026-08-09T07:15:00.000Z", nextPublishAt: null, detail: "Existing image posts with the Field Notes template." },
];

const content: readonly ContentView[] = [
  { id: "content_field_audio", title: "Why quiet brands still travel", caption: "A field note on making useful work discoverable without making it loud.", mediaKind: "video", origin: "Manual upload", receivedAt: "2026-08-11T03:32:00.000Z", status: "partial_success", scheduledFor: null, durationSeconds: 48, outcomes: [
    { destination: "@studio.kestrel", provider: "instagram", status: "published", detail: "Published at 08:41 PKT", canRetry: false },
    { destination: "Kestrel Field Notes", provider: "facebook", status: "failed", detail: "Page engagement permission is missing", canRetry: true },
    { destination: "@kestrel.team", provider: "tiktok", status: "processing", detail: "Provider is processing the upload", canRetry: false },
  ] },
  { id: "content_route_map", title: "A route map for one useful idea", caption: "One source, three exact destinations, and no mystery about what happens next.", mediaKind: "carousel", origin: "Instagram · @studio.kestrel", receivedAt: "2026-08-10T14:25:00.000Z", status: "scheduled", scheduledFor: "2026-08-12T09:30:00.000Z", durationSeconds: null, outcomes: [
    { destination: "Kestrel Field Notes", provider: "facebook", status: "scheduled", detail: "12 Aug at 14:30 PKT", canRetry: false },
  ] },
  { id: "content_late_cut", title: "Interview cut 03", caption: "The moment a good constraint becomes a recognizable voice.", mediaKind: "video", origin: "Clip · Launch interview", receivedAt: "2026-08-10T11:10:00.000Z", status: "cancelled", scheduledFor: null, durationSeconds: 27, outcomes: [
    { destination: "@kestrel.team", provider: "tiktok", status: "cancelled", detail: "Cancelled by Shad before upload", canRetry: false },
  ] },
  { id: "content_queued", title: "Field notebook scan", caption: "A scanned page waiting for its publishing window.", mediaKind: "image", origin: "Manual upload", receivedAt: "2026-08-10T09:12:00.000Z", status: "queued", scheduledFor: "2026-08-13T08:00:00.000Z", durationSeconds: null, outcomes: [{ destination: "@studio.kestrel", provider: "instagram", status: "queued", detail: "Waiting for the scheduled worker", canRetry: false }] },
  { id: "content_syncing", title: "Studio walk-through", caption: "A source video currently reconciling provider metadata.", mediaKind: "video", origin: "Instagram · @studio.kestrel", receivedAt: "2026-08-10T08:24:00.000Z", status: "syncing", scheduledFor: null, durationSeconds: 62, outcomes: [{ destination: "Kestrel Field Notes", provider: "facebook", status: "syncing", detail: "Source asset metadata is reconciling", canRetry: false }] },
  { id: "content_moderation", title: "Materials and process", caption: "A studio process post in provider moderation.", mediaKind: "video", origin: "Manual upload", receivedAt: "2026-08-09T16:00:00.000Z", status: "moderation", scheduledFor: null, durationSeconds: 31, outcomes: [{ destination: "@kestrel.team", provider: "tiktok", status: "moderation", detail: "Provider review is in progress", canRetry: false }] },
  { id: "content_skipped", title: "Duplicate archive note", caption: "A duplicate source item excluded by workflow scope.", mediaKind: "image", origin: "Instagram · @studio.kestrel", receivedAt: "2026-08-09T09:20:00.000Z", status: "skipped", scheduledFor: null, durationSeconds: null, outcomes: [{ destination: "Kestrel Field Notes", provider: "facebook", status: "skipped", detail: "Skipped because this source was already published", canRetry: false }] },
];

const schedule: readonly CalendarEventView[] = [
  { id: "event_1", title: "A route map for one useful idea", date: "2026-08-12", time: "14:30", destinations: ["Kestrel Field Notes"], status: "scheduled" },
  { id: "event_2", title: "Launch interview · cut 04", date: "2026-08-13", time: "17:30", destinations: ["@studio.kestrel", "@kestrel.team"], status: "scheduled" },
  { id: "event_3", title: "Weekly field notes · episode 18", date: "2026-08-15", time: "11:00", destinations: ["Kestrel Field Notes", "@kestrel.team"], status: "queued" },
];

const clips: readonly ClipView[] = [
  { id: "clip_01", label: "Constraint becomes voice", sourceTitle: "Launch interview — full recording", startSeconds: 42, endSeconds: 69, durationSeconds: 412, destinationLimitSeconds: 90 },
  { id: "clip_02", label: "The distribution question", sourceTitle: "Launch interview — full recording", startSeconds: 128, endSeconds: 181, durationSeconds: 412, destinationLimitSeconds: 90 },
];

const templateFixtures: readonly unknown[] = [
  { id: "template_field_notes", name: "Field Notes portrait", aspectRatio: "9:16", updatedAt: "2026-08-10T09:18:00.000Z", usage: "workflow", layers: [
    { id: "layer_source", type: "source_frame", label: "Source video", zIndex: 0 },
    { id: "layer_shape", type: "shape", label: "Headline ground", shape: "rectangle", zIndex: 1 },
    { id: "layer_headline", type: "headline", label: "Post title", binding: "title", zIndex: 2 },
    { id: "layer_captions", type: "captions", label: "Captions", zIndex: 3 },
    { id: "layer_progress", type: "progress", label: "Progress", zIndex: 4 },
  ] },
  { id: "template_square", name: "Archive square", aspectRatio: "1:1", updatedAt: "2026-08-04T07:24:00.000Z", usage: "workflow", layers: [
    { id: "layer_source_square", type: "source_frame", label: "Source image", zIndex: 0 },
    { id: "layer_static", type: "static_text", label: "Series label", text: "FROM THE ARCHIVE", zIndex: 1 },
    { id: "layer_headline_square", type: "headline", label: "Post title", binding: "title", zIndex: 2 },
  ] },
];
const templates: readonly TemplateView[] = templateFixtures.map(parseTemplateDocument);

const activity: readonly ActivityView[] = [
  { id: "act_1", at: "08:44", title: "Partial publish needs attention", detail: "Facebook failed while Instagram published and TikTok is processing.", tone: "warning" },
  { id: "act_2", at: "08:41", title: "Published to @studio.kestrel", detail: "Why quiet brands still travel · Instagram Reel", tone: "success" },
  { id: "act_3", at: "08:38", title: "Facebook permission changed", detail: "Kestrel Field Notes no longer grants page engagement access.", tone: "danger" },
  { id: "act_4", at: "07:52", title: "Source scan completed", detail: "No new eligible posts were found for Archive recirculation.", tone: "neutral" },
];

const usage: UsageView = { period: "1–31 Aug 2026", published: 184, transformedMinutes: 312, storageGb: 18.4, publicationLimit: 500, transformedMinuteLimit: 600, storageLimitGb: 50 };
const team: readonly TeamMemberView[] = [
  { id: "member_shad", name: "Shad Khan", email: "shad@studiokestrel.test", role: "owner", joinedAt: "2026-06-18T10:00:00.000Z" },
  { id: "member_mina", name: "Mina Abbas", email: "mina@studiokestrel.test", role: "editor", joinedAt: "2026-07-02T12:30:00.000Z" },
  { id: "member_omar", name: "Omar Raza", email: "omar@studiokestrel.test", role: "viewer", joinedAt: null },
];
const security: SecurityView = { lastPasswordChange: "2026-07-20T08:15:00.000Z", mfaEnabled: false, activeSessions: [{ id: "session_current", device: "Safari on macOS", location: "Karachi, PK", lastSeenAt: "2026-08-11T05:19:00.000Z", current: true }, { id: "session_phone", device: "Safari on iPhone", location: "Karachi, PK", lastSeenAt: "2026-08-10T18:42:00.000Z", current: false }] };
const privacy: PrivacyView = { retentionDays: 90, providerDeletionPending: false, exportRequestedAt: null };

export function getMockAdminView(authorized: boolean): AdminView {
  if (!authorized) return { authorized: false };
  return {
    authorized: true,
    queueDepth: 12,
    failingJobs: 2,
    providerIncidents: [{ provider: "facebook", state: "degraded", detail: "Elevated permission failures for page publishing." }],
  };
}

export class MockProductDataClient implements ProductDataClient {
  async getSession() { return session; }
  async getOnboarding() { return { completedSteps: ["workspace"], canExit: true } as const; }
  async listConnections() { return connections; }
  async listWorkflows() { return workflows; }
  async getWorkflow(id: string) { return workflows.find((item) => item.id === id) ?? null; }
  async listContent() { return content; }
  async getContent(id: string) { return content.find((item) => item.id === id) ?? null; }
  async listSchedule() { return schedule; }
  async listClips() { return clips; }
  async listTemplates() { return templates; }
  async getTemplate(id: string) { return templates.find((item) => item.id === id) ?? null; }
  async listActivity() { return activity; }
  async listTeam() { return team; }
  async getSecurity() { return security; }
  async getPrivacy() { return privacy; }
  async getUsage() { return usage; }
  async getAdmin(): Promise<AdminView> { return getMockAdminView(process.env.PRODUCT_ADMIN_AUTHORIZED === "true"); }
}
