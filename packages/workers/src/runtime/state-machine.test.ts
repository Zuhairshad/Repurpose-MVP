import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createStateMachine,
  publicationMachine,
  jobMachine,
  connectionMachine,
  IllegalTransitionError,
} from "./state-machine";

test("publication FSM: pending -> processing -> published is legal", () => {
  publicationMachine.transition("pending", "processing");
  publicationMachine.transition("processing", "published");
});

test("publication FSM: published is terminal", () => {
  assert.throws(
    () => publicationMachine.transition("published", "processing"),
    IllegalTransitionError,
  );
});

test("job FSM: retrying -> succeeded is illegal (must re-queue first)", () => {
  assert.throws(
    () => jobMachine.transition("retrying", "succeeded"),
    IllegalTransitionError,
  );
});

test("connection FSM: revoked is terminal", () => {
  assert.throws(
    () => connectionMachine.transition("revoked", "active"),
    IllegalTransitionError,
  );
});

test("self-transition is a no-op, not an error", () => {
  assert.equal(publicationMachine.transition("processing", "processing"), "processing");
});

test("custom FSM enforces declared transitions", () => {
  const fsm = createStateMachine({
    a: ["b"],
    b: ["c"],
    c: [],
  } as const);
  assert.ok(fsm.canTransition("a", "b"));
  assert.ok(!fsm.canTransition("a", "c"));
  assert.throws(() => fsm.transition("a", "c"), IllegalTransitionError);
});
