import type { WorkspaceId } from "./auth";
import type { ConnectedAccountId } from "./connections";
import type { ProviderId } from "./providers";
import type { TemplateId } from "./content";
import type { ScheduleRule } from "./schedule";

export type WorkflowId = string & { readonly __brand: "WorkflowId" };

export type SourceBinding =
  | { kind: "connected_account"; connectedAccountId: ConnectedAccountId }
  | { kind: "manual_upload" };

export interface InstagramDestinationSettings {
  provider: "instagram";
  publishAs: "feed" | "reel" | "story";
  firstComment: string | null;
  templateId: TemplateId | null;
}

export interface FacebookDestinationSettings {
  provider: "facebook";
  publishAs: "feed" | "reel";
  pageId: string;
  templateId: TemplateId | null;
}

export interface TikTokDestinationSettings {
  provider: "tiktok";
  privacyLevel: "public_to_everyone" | "mutual_follow_friends" | "self_only";
  allowComments: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  templateId: TemplateId | null;
}

export type DestinationSettings =
  | InstagramDestinationSettings
  | FacebookDestinationSettings
  | TikTokDestinationSettings;

export interface DestinationBinding {
  connectedAccountId: ConnectedAccountId;
  provider: ProviderId;
  settings: DestinationSettings;
}

export interface Workflow {
  id: WorkflowId;
  workspaceId: WorkspaceId;
  name: string;
  enabled: boolean;
  source: SourceBinding;
  destinations: readonly DestinationBinding[];
  schedule: ScheduleRule;
  createdAt: string;
  updatedAt: string;
}
