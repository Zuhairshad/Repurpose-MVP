import { randomUUID } from "node:crypto";
import type {
  Publication,
  PublicationId,
} from "@repurpose/contracts";

import type { OutboxRecord } from "../runtime/outbox";
import type { WorkflowTriggerRepo } from "./ports";

export interface InMemoryWorkflowTriggerRepo extends WorkflowTriggerRepo {
  readonly publications: ReadonlyMap<string, Publication>;
  readonly outbox: ReadonlyMap<string, OutboxRecord>;
}

export interface InMemoryWorkflowTriggerConfig {
  id?: () => string;
  now?: () => Date;
  /** Test-only fault injection: zero-based outbox insert index. */
  failOutboxAt?: number;
}

/** Transactional in-memory implementation used by deterministic tests. */
export function createInMemoryWorkflowTriggerRepo(
  cfg: InMemoryWorkflowTriggerConfig = {},
): InMemoryWorkflowTriggerRepo {
  const publications = new Map<string, Publication>();
  const outbox = new Map<string, OutboxRecord>();
  const claims = new Map<string, readonly PublicationId[]>();
  const id = cfg.id ?? randomUUID;
  const now = cfg.now ?? (() => new Date());

  return {
    publications,
    outbox,
    async trigger(input) {
      const prior = claims.get(input.idempotencyKey);
      if (prior) return { publicationIds: prior };

      const createdAt = now().toISOString();
      const pendingPublications: Publication[] = [];
      const pendingOutbox: OutboxRecord[] = [];

      for (const [index, destination] of input.workflow.destinations.entries()) {
        const publicationId = id() as PublicationId;
        const publication: Publication = {
          id: publicationId,
          workspaceId: input.workspaceId,
          workflowId: input.workflow.id,
          connectedAccountId: destination.connectedAccountId,
          sourceContentId: input.source.id,
          state: "pending",
          providerPostId: null,
          scheduledFor: input.scheduledFor,
          publishedAt: null,
          attempts: 0,
          lastError: null,
          createdAt,
          updatedAt: createdAt,
        };
        pendingPublications.push(publication);

        if (cfg.failOutboxAt === index) {
          throw new Error("injected outbox failure");
        }
        const recipeHash = input.mediaRecipeHashes[destination.connectedAccountId];
        pendingOutbox.push({
          id: id(),
          workspaceId: input.workspaceId,
          topic: recipeHash ? "media.transform" : "publication.dispatch",
          payload: recipeHash ? { publicationId, recipeHash } : { publicationId },
          availableAt: input.scheduledFor,
          deliveredAt: null,
          createdAt,
        });
      }

      // Commit only after the complete batch has been assembled successfully.
      for (const publication of pendingPublications) {
        publications.set(publication.id, publication);
      }
      for (const record of pendingOutbox) outbox.set(record.id, record);
      const publicationIds = pendingPublications.map((item) => item.id);
      claims.set(input.idempotencyKey, publicationIds);
      return { publicationIds };
    },
  };
}
