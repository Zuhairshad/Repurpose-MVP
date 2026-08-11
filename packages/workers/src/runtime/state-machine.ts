/**
 * Tiny typed FSM. Declare allowed transitions once; `transition(from, to)`
 * throws `IllegalTransitionError` otherwise. Publications, jobs, and
 * connections each get their own `StateMachine<S>` so double-transitions from
 * concurrent workers become loud test failures instead of silent data drift.
 */
export class IllegalTransitionError<S extends string> extends Error {
  constructor(public readonly from: S, public readonly to: S) {
    super(`illegal state transition: ${from} -> ${to}`);
    this.name = "IllegalTransitionError";
  }
}

export interface StateMachine<S extends string> {
  readonly states: ReadonlySet<S>;
  canTransition(from: S, to: S): boolean;
  transition(from: S, to: S): S;
  allowedFrom(from: S): readonly S[];
}

export function createStateMachine<const M extends Readonly<Record<string, readonly string[]>>>(
  transitions: M,
): StateMachine<Extract<keyof M, string>> {
  type S = Extract<keyof M, string>;
  const table = transitions as unknown as Readonly<Record<S, readonly S[]>>;
  const states = new Set<S>(Object.keys(table) as S[]);
  for (const targets of Object.values(table) as unknown as readonly (readonly S[])[]) {
    for (const t of targets) states.add(t);
  }

  return {
    states,
    canTransition(from: S, to: S) {
      const allowed = table[from];
      if (!allowed) return false;
      return allowed.includes(to);
    },
    transition(from: S, to: S) {
      if (from === to) return to;
      const allowed = table[from];
      if (!allowed || !allowed.includes(to)) {
        throw new IllegalTransitionError(from, to);
      }
      return to;
    },
    allowedFrom(from: S) {
      return table[from] ?? [];
    },
  };
}

/** Publication FSM mirrors PublicationState in contracts. */
export const publicationMachine = createStateMachine({
  pending: ["uploading", "processing", "scheduled", "failed", "cancelled"],
  uploading: ["processing", "failed", "cancelled"],
  processing: ["scheduled", "published", "failed", "cancelled"],
  scheduled: ["processing", "published", "failed", "cancelled"],
  published: [],
  failed: [],
  cancelled: [],
});

/** Job FSM mirrors JobState in contracts. */
export const jobMachine = createStateMachine({
  queued: ["running", "failed", "dead_letter"],
  running: ["succeeded", "failed", "retrying", "dead_letter"],
  retrying: ["queued", "dead_letter"],
  succeeded: [],
  failed: ["retrying", "dead_letter"],
  dead_letter: [],
});

/** Connection FSM. */
export const connectionMachine = createStateMachine({
  linking: ["active", "revoked"],
  active: ["needs_reauth", "revoked", "expired"],
  needs_reauth: ["active", "revoked"],
  expired: ["active", "revoked"],
  revoked: [],
});
