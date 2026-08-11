import { test } from "node:test";
import assert from "node:assert/strict";
import type { ScheduleRule } from "@repurpose/contracts";

import { nextRunAt } from "./schedule";

test("immediate schedules run at the supplied instant", () => {
  const from = new Date("2027-01-02T03:04:05.000Z");
  assert.equal(nextRunAt({ kind: "immediate" }, from, "UTC")?.toISOString(), from.toISOString());
});

test("one-time schedules in the past run immediately", () => {
  const from = new Date("2027-01-02T03:04:05.000Z");
  const rule: ScheduleRule = {
    kind: "at",
    runAt: "2027-01-01T09:00:00",
    timezone: "America/New_York",
  };
  assert.equal(nextRunAt(rule, from, "UTC")?.toISOString(), from.toISOString());
});

test("spring-forward nonexistent time rolls forward by the DST gap", () => {
  const rule: ScheduleRule = {
    kind: "recurring",
    cron: "30 2 * * *",
    timezone: "America/New_York",
    startAt: null,
    endAt: null,
  };
  const result = nextRunAt(rule, new Date("2027-03-14T05:00:00.000Z"), "UTC");
  assert.equal(result?.toISOString(), "2027-03-14T07:30:00.000Z");
});

test("fall-back overlap returns each real occurrence in order", () => {
  const rule: ScheduleRule = {
    kind: "recurring",
    cron: "30 1 * * *",
    timezone: "America/New_York",
    startAt: null,
    endAt: null,
  };
  assert.equal(
    nextRunAt(rule, new Date("2027-11-07T04:00:00.000Z"), "UTC")?.toISOString(),
    "2027-11-07T05:30:00.000Z",
  );
  assert.equal(
    nextRunAt(rule, new Date("2027-11-07T05:45:00.000Z"), "UTC")?.toISOString(),
    "2027-11-07T06:30:00.000Z",
  );
});

test("recurring schedules preserve local time across timezones", () => {
  const tokyo: ScheduleRule = {
    kind: "recurring",
    cron: "0 9 * * *",
    timezone: "Asia/Tokyo",
    startAt: null,
    endAt: null,
  };
  const newYork: ScheduleRule = { ...tokyo, timezone: "America/New_York" };
  const from = new Date("2027-01-01T00:30:00.000Z");
  assert.equal(nextRunAt(tokyo, from, "UTC")?.toISOString(), "2027-01-02T00:00:00.000Z");
  assert.equal(nextRunAt(newYork, from, "UTC")?.toISOString(), "2027-01-01T14:00:00.000Z");
});

test("cron parser supports ranges, lists, steps, and Sunday 7", () => {
  const rule: ScheduleRule = {
    kind: "recurring",
    cron: "*/15 8-9 * 1,2 7",
    timezone: "UTC",
    startAt: null,
    endAt: null,
  };
  assert.equal(
    nextRunAt(rule, new Date("2027-01-03T08:01:00.000Z"), "UTC")?.toISOString(),
    "2027-01-03T08:15:00.000Z",
  );
});

test("full-range day fields retain wildcard semantics and stepped values can start mid-range", () => {
  const rule: ScheduleRule = {
    kind: "recurring",
    cron: "5/10 8 1-31 * 1",
    timezone: "UTC",
    startAt: null,
    endAt: null,
  };
  assert.equal(
    nextRunAt(rule, new Date("2027-02-02T08:01:00.000Z"), "UTC")?.toISOString(),
    "2027-02-08T08:05:00.000Z",
  );
});

test("recurring schedules stop at endAt and reject malformed cron", () => {
  const ended: ScheduleRule = {
    kind: "recurring",
    cron: "0 9 * * *",
    timezone: "UTC",
    startAt: null,
    endAt: "2027-01-01T08:59:00.000Z",
  };
  assert.equal(nextRunAt(ended, new Date("2027-01-01T08:00:00.000Z"), "UTC"), null);
  assert.throws(
    () => nextRunAt({ ...ended, cron: "0 9 * *" }, new Date("2026-01-01T00:00:00Z"), "UTC"),
    /five fields/,
  );
});
