import type { ScheduleRule } from "@repurpose/contracts";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

const MINUTE_MS = 60_000;
const MAX_LOOKAHEAD_DAYS = 366 * 5;
const OFFSET_PROBE_HOURS = [-36, -12, -6, 6, 12, 36] as const;

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface CronField {
  values: readonly number[];
  wildcard: boolean;
}

interface ParsedCron {
  minute: CronField;
  hour: CronField;
  dayOfMonth: CronField;
  month: CronField;
  dayOfWeek: CronField;
}

/**
 * Return the first run strictly after `from` for recurring rules. One-time
 * rules in the past run immediately. Wall-clock schedules are resolved in the
 * rule timezone, including both sides of a fall-back overlap. A nonexistent
 * spring-forward time rolls forward by the size of the DST gap.
 */
export function nextRunAt(
  rule: ScheduleRule,
  from: Date,
  timezone: string,
): Date | null {
  assertValidDate(from, "from");
  assertTimeZone(timezone);

  if (rule.kind === "immediate") return new Date(from);

  const ruleTimezone = rule.timezone || timezone;
  assertTimeZone(ruleTimezone);

  if (rule.kind === "at") {
    const scheduled = parseScheduledInstant(rule.runAt, ruleTimezone);
    return scheduled.getTime() <= from.getTime() ? new Date(from) : scheduled;
  }

  const cron = parseCron(rule.cron);
  const startAt = rule.startAt
    ? parseScheduledInstant(rule.startAt, ruleTimezone)
    : null;
  const endAt = rule.endAt
    ? parseScheduledInstant(rule.endAt, ruleTimezone)
    : null;

  if (endAt && endAt.getTime() <= from.getTime()) return null;
  if (startAt && endAt && startAt.getTime() > endAt.getTime()) {
    throw new Error("recurring schedule startAt must not be after endAt");
  }

  const firstWall = wallTimeInZone(from, ruleTimezone);
  const firstDay = new Date(
    Date.UTC(firstWall.year, firstWall.month - 1, firstWall.day),
  );

  for (let dayOffset = 0; dayOffset <= MAX_LOOKAHEAD_DAYS; dayOffset++) {
    const day = new Date(firstDay.getTime() + dayOffset * 24 * 60 * MINUTE_MS);
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth() + 1;
    const dayOfMonth = day.getUTCDate();
    const dayOfWeek = day.getUTCDay();

    if (!cron.month.values.includes(month)) continue;
    if (!matchesDay(cron, dayOfMonth, dayOfWeek)) continue;

    const candidates: Date[] = [];
    for (const hour of cron.hour.values) {
      for (const minute of cron.minute.values) {
        candidates.push(
          ...resolveWallTime(
            { year, month, day: dayOfMonth, hour, minute, second: 0 },
            ruleTimezone,
          ),
        );
      }
    }

    candidates.sort((a, b) => a.getTime() - b.getTime());
    for (const candidate of candidates) {
      if (candidate.getTime() <= from.getTime()) continue;
      if (startAt && candidate.getTime() < startAt.getTime()) continue;
      if (endAt && candidate.getTime() > endAt.getTime()) return null;
      return candidate;
    }
  }

  return null;
}

function parseCron(expression: string): ParsedCron {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error("recurring cron must contain exactly five fields");
  }

  const minute = parseCronField(required(fields[0]), 0, 59, "minute");
  const hour = parseCronField(required(fields[1]), 0, 23, "hour");
  const dayOfMonth = parseCronField(required(fields[2]), 1, 31, "day of month");
  const month = parseCronField(required(fields[3]), 1, 12, "month");
  const rawDayOfWeek = parseCronField(required(fields[4]), 0, 7, "day of week");
  const dayOfWeek: CronField = {
    wildcard: rawDayOfWeek.wildcard,
    values: [...new Set(rawDayOfWeek.values.map((value) => value === 7 ? 0 : value))]
      .sort((a, b) => a - b),
  };

  return { minute, hour, dayOfMonth, month, dayOfWeek };
}

function parseCronField(
  source: string,
  min: number,
  max: number,
  label: string,
): CronField {
  const values = new Set<number>();

  for (const segment of source.split(",")) {
    if (!segment) throw new Error(`invalid ${label} cron field`);
    const [rangePart, stepPart, extra] = segment.split("/");
    if (extra !== undefined || !rangePart) {
      throw new Error(`invalid ${label} cron field`);
    }
    const step = stepPart === undefined ? 1 : parseInteger(stepPart, label);
    if (step < 1) throw new Error(`${label} cron step must be positive`);

    let start: number;
    let end: number;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const parts = rangePart.split("-");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`invalid ${label} cron range`);
      }
      start = parseInteger(parts[0], label);
      end = parseInteger(parts[1], label);
    } else {
      start = parseInteger(rangePart, label);
      end = stepPart === undefined ? start : max;
    }

    if (start < min || end > max || start > end) {
      throw new Error(`${label} cron value must be between ${min} and ${max}`);
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }

  if (values.size === 0) throw new Error(`invalid ${label} cron field`);
  const sorted = [...values].sort((a, b) => a - b);
  const wildcard = sorted.length === max - min + 1 &&
    sorted.every((value, index) => value === min + index);
  return { values: sorted, wildcard };
}

function matchesDay(cron: ParsedCron, dayOfMonth: number, dayOfWeek: number): boolean {
  const domMatches = cron.dayOfMonth.values.includes(dayOfMonth);
  const dowMatches = cron.dayOfWeek.values.includes(dayOfWeek);
  if (cron.dayOfMonth.wildcard && cron.dayOfWeek.wildcard) return true;
  if (cron.dayOfMonth.wildcard) return dowMatches;
  if (cron.dayOfWeek.wildcard) return domMatches;
  return domMatches || dowMatches;
}

function parseScheduledInstant(value: string, timezone: string): Date {
  if (/(?:z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    const instant = new Date(value);
    assertValidDate(instant, "scheduled timestamp");
    return instant;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/.exec(value);
  if (!match) {
    throw new Error("scheduled timestamp must be ISO-8601 with a time");
  }
  const wall: WallTime = {
    year: Number(required(match[1])),
    month: Number(required(match[2])),
    day: Number(required(match[3])),
    hour: Number(required(match[4])),
    minute: Number(required(match[5])),
    second: Number(match[6] ?? "0"),
  };
  validateWallTime(wall);
  return required(resolveWallTime(wall, timezone)[0]);
}

function resolveWallTime(wall: WallTime, timezone: string): Date[] {
  validateWallTime(wall);
  const source = wallTimeString(wall);
  const base = fromZonedTime(source, timezone);
  const observed = wallTimeInZone(base, timezone);

  if (sameWallTime(observed, wall)) {
    const exact = new Map<number, Date>([[base.getTime(), base]]);
    const baseOffset = offsetMinutesAt(base, timezone);
    for (const hours of OFFSET_PROBE_HOURS) {
      const probe = new Date(base.getTime() + hours * 60 * MINUTE_MS);
      const alternateOffset = offsetMinutesAt(probe, timezone);
      const candidate = new Date(
        base.getTime() + (baseOffset - alternateOffset) * MINUTE_MS,
      );
      if (sameWallTime(wallTimeInZone(candidate, timezone), wall)) {
        exact.set(candidate.getTime(), candidate);
      }
    }
    return [...exact.values()].sort((a, b) => a.getTime() - b.getTime());
  }

  // The local time is inside a forward DST gap. date-fns-tz maps it to the
  // wall time before the gap; move by the round-trip difference so 02:30 in a
  // one-hour gap becomes 03:30, preserving minutes instead of skipping a day.
  const intendedWallEpoch = wallEpoch(wall);
  const observedWallEpoch = wallEpoch(observed);
  const rolled = new Date(base.getTime() + intendedWallEpoch - observedWallEpoch);
  return [rolled];
}

function offsetMinutesAt(date: Date, timezone: string): number {
  const rendered = formatInTimeZone(date, timezone, "xxx");
  if (rendered === "Z") return 0;
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(rendered);
  if (!match) throw new Error(`failed to resolve timezone offset for ${timezone}`);
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(required(match[2])) * 60 + Number(required(match[3])));
}

function wallTimeInZone(date: Date, timezone: string): WallTime {
  const rendered = formatInTimeZone(date, timezone, "yyyy-MM-dd-HH-mm-ss");
  const match = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})$/.exec(rendered);
  if (!match) throw new Error(`failed to render time in ${timezone}`);
  return {
    year: Number(required(match[1])),
    month: Number(required(match[2])),
    day: Number(required(match[3])),
    hour: Number(required(match[4])),
    minute: Number(required(match[5])),
    second: Number(required(match[6])),
  };
}

function wallTimeString(wall: WallTime): string {
  return `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}T${pad(wall.hour)}:${pad(wall.minute)}:${pad(wall.second)}`;
}

function wallEpoch(wall: WallTime): number {
  return Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
}

function sameWallTime(left: WallTime, right: WallTime): boolean {
  return left.year === right.year &&
    left.month === right.month &&
    left.day === right.day &&
    left.hour === right.hour &&
    left.minute === right.minute &&
    left.second === right.second;
}

function validateWallTime(wall: WallTime): void {
  if (
    !Number.isInteger(wall.year) ||
    wall.month < 1 || wall.month > 12 ||
    wall.day < 1 || wall.day > 31 ||
    wall.hour < 0 || wall.hour > 23 ||
    wall.minute < 0 || wall.minute > 59 ||
    wall.second < 0 || wall.second > 59
  ) {
    throw new Error("invalid wall-clock timestamp");
  }
  const roundTrip = new Date(wallEpoch(wall));
  if (
    roundTrip.getUTCFullYear() !== wall.year ||
    roundTrip.getUTCMonth() + 1 !== wall.month ||
    roundTrip.getUTCDate() !== wall.day
  ) {
    throw new Error("invalid wall-clock calendar date");
  }
}

function assertTimeZone(timezone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date(0));
  } catch {
    throw new Error(`invalid timezone: ${timezone}`);
  }
}

function assertValidDate(date: Date, label: string): void {
  if (Number.isNaN(date.getTime())) throw new Error(`${label} must be a valid date`);
}

function parseInteger(value: string, label: string): number {
  if (!/^\d+$/.test(value)) throw new Error(`invalid ${label} cron value`);
  return Number(value);
}

function pad(value: number, width = 2): string {
  return value.toString().padStart(width, "0");
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("unexpected missing value");
  return value;
}
