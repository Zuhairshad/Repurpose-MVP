import type { ConnectionHealth, PublicationStatusView, WorkflowHealth } from "./product-data/types";

export function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Karachi",
    hour12: false,
  }).format(new Date(value));
}

export function formatStatus(value: string): string {
  return value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}

export function connectionTone(status: ConnectionHealth): "success" | "warning" | "danger" | "info" | "neutral" {
  if (status === "healthy") return "success";
  if (status === "expiring" || status === "permission_limited" || status === "oauth_cancelled") return "warning";
  if (status === "expired" || status === "revoked" || status === "wrong_identity" || status === "oauth_blocked") return "danger";
  return "neutral";
}

export function workflowTone(status: WorkflowHealth): "success" | "warning" | "danger" | "info" | "neutral" {
  if (status === "active") return "success";
  if (status === "degraded") return "warning";
  if (status === "syncing") return "info";
  return "neutral";
}

export function publicationTone(status: PublicationStatusView): "success" | "warning" | "danger" | "info" | "neutral" {
  if (status === "published") return "success";
  if (status === "failed") return "danger";
  if (status === "partial_success" || status === "moderation" || status === "skipped") return "warning";
  if (status === "queued" || status === "syncing" || status === "uploading" || status === "processing" || status === "scheduled") return "info";
  return "neutral";
}
