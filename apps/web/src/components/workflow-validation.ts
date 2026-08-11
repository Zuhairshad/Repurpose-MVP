export type WorkflowAction = "original" | "template" | "clips";
export type WorkflowDestination = "facebook" | "instagram" | "tiktok";

export function getWorkflowConflict(destination: WorkflowDestination, action: WorkflowAction): string | null {
  if (destination === "tiktok" && action === "template") {
    return "This TikTok identity supports video upload, but the selected template outputs a 4:5 image. Choose original video, clips, or a validated 9:16 video template.";
  }
  return null;
}
