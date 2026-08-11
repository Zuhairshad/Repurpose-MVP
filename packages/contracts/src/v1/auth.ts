export type UserId = string & { readonly __brand: "UserId" };
export type WorkspaceId = string & { readonly __brand: "WorkspaceId" };

export type Role = "owner" | "admin" | "editor" | "viewer";

export interface SessionIdentity {
  userId: UserId;
  email: string;
  workspaceId: WorkspaceId;
  role: Role;
}

export interface Workspace {
  id: WorkspaceId;
  name: string;
  slug: string;
  createdAt: string;
}

export interface WorkspaceMember {
  workspaceId: WorkspaceId;
  userId: UserId;
  role: Role;
  invitedAt: string;
  joinedAt: string | null;
}

export const ROLE_RANK: Record<Role, number> = {
  viewer: 0,
  editor: 1,
  admin: 2,
  owner: 3,
};

export function hasAtLeastRole(actual: Role, required: Role): boolean {
  return ROLE_RANK[actual] >= ROLE_RANK[required];
}
