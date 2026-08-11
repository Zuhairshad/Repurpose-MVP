export type TimezoneRule = string;

export type ScheduleRule =
  | { kind: "immediate" }
  | { kind: "at"; runAt: string; timezone: TimezoneRule }
  | {
      kind: "recurring";
      cron: string;
      timezone: TimezoneRule;
      startAt: string | null;
      endAt: string | null;
    };
