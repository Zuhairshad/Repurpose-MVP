import type { MediaKind, ProviderId, PublicationState } from "@repurpose/contracts";

export type PublishModeView = "disabled" | "sandbox" | "live";
export type ConnectionHealth = "healthy" | "expiring" | "expired" | "revoked" | "permission_limited" | "wrong_identity" | "oauth_blocked" | "oauth_cancelled";
export type WorkflowHealth = "active" | "paused" | "degraded" | "syncing";
export type PublicationStatusView = PublicationState | "queued" | "syncing" | "moderation" | "skipped" | "partial_success";

export interface SessionView {
  workspaceName: string;
  memberName: string;
  email: string;
  role: "owner" | "admin" | "editor" | "viewer";
  publishMode: PublishModeView;
}

export interface ConnectionView {
  id: string;
  provider: ProviderId;
  handle: string;
  displayName: string;
  identityType: string;
  health: ConnectionHealth;
  detail: string;
  action: string;
  lastVerifiedAt: string;
  capabilities: readonly string[];
}

export interface WorkflowView {
  id: string;
  name: string;
  health: WorkflowHealth;
  source: string;
  destinations: readonly string[];
  action: "original" | "template" | "clips";
  schedule: string;
  lastSyncAt: string;
  nextPublishAt: string | null;
  detail: string;
}

export interface PublicationOutcomeView {
  destination: string;
  provider: ProviderId;
  status: PublicationStatusView;
  detail: string;
  canRetry: boolean;
}

export interface ContentView {
  id: string;
  title: string;
  caption: string;
  mediaKind: MediaKind;
  origin: string;
  receivedAt: string;
  status: PublicationStatusView;
  scheduledFor: string | null;
  durationSeconds: number | null;
  outcomes: readonly PublicationOutcomeView[];
}

export interface CalendarEventView {
  id: string;
  title: string;
  date: string;
  time: string;
  destinations: readonly string[];
  status: PublicationStatusView;
}

export interface ClipView {
  id: string;
  label: string;
  sourceTitle: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  destinationLimitSeconds: number;
}

export type TemplateLayerView =
  | { id: string; type: "source_frame"; label: string; zIndex: number }
  | { id: string; type: "headline"; label: string; binding: "title" | "caption"; zIndex: number }
  | { id: string; type: "static_text"; label: string; text: string; zIndex: number }
  | { id: string; type: "captions"; label: string; zIndex: number }
  | { id: string; type: "progress"; label: string; zIndex: number }
  | { id: string; type: "shape"; label: string; shape: "rectangle" | "circle"; zIndex: number };

export interface TemplateView {
  id: string;
  name: string;
  aspectRatio: "1:1" | "4:5" | "9:16" | "16:9";
  updatedAt: string;
  usage: "workflow" | "post_override";
  layers: readonly TemplateLayerView[];
}

export interface ActivityView {
  id: string;
  at: string;
  title: string;
  detail: string;
  tone: "neutral" | "success" | "warning" | "danger" | "info";
}

export interface UsageView {
  period: string;
  published: number;
  transformedMinutes: number;
  storageGb: number;
  publicationLimit: number;
  transformedMinuteLimit: number;
  storageLimitGb: number;
}

export interface TeamMemberView {
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "editor" | "viewer";
  joinedAt: string | null;
}

export interface SecurityView {
  lastPasswordChange: string;
  activeSessions: readonly { id: string; device: string; location: string; lastSeenAt: string; current: boolean }[];
  mfaEnabled: boolean;
}

export interface PrivacyView {
  retentionDays: number;
  providerDeletionPending: boolean;
  exportRequestedAt: string | null;
}

export interface AdminView {
  authorized: boolean;
  queueDepth?: number;
  failingJobs?: number;
  providerIncidents?: readonly { provider: ProviderId; state: string; detail: string }[];
}

export interface ProductDataClient {
  getSession(): Promise<SessionView>;
  getOnboarding(): Promise<{ completedSteps: readonly string[]; canExit: boolean }>;
  listConnections(): Promise<readonly ConnectionView[]>;
  listWorkflows(): Promise<readonly WorkflowView[]>;
  getWorkflow(id: string): Promise<WorkflowView | null>;
  listContent(): Promise<readonly ContentView[]>;
  getContent(id: string): Promise<ContentView | null>;
  listSchedule(): Promise<readonly CalendarEventView[]>;
  listClips(): Promise<readonly ClipView[]>;
  listTemplates(): Promise<readonly TemplateView[]>;
  getTemplate(id: string): Promise<TemplateView | null>;
  listActivity(): Promise<readonly ActivityView[]>;
  listTeam(): Promise<readonly TeamMemberView[]>;
  getSecurity(): Promise<SecurityView>;
  getPrivacy(): Promise<PrivacyView>;
  getUsage(): Promise<UsageView>;
  getAdmin(): Promise<AdminView>;
}

export type ProductResult<T> = { ok: true; data: T } | { ok: false; reason: string };
