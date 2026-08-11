export interface FeatureFlags {
  readonly clipsEditor: boolean;
  readonly calendarView: boolean;
  readonly templates: boolean;
  readonly adminOps: boolean;
}

export const DEFAULT_FLAGS: FeatureFlags = Object.freeze({
  clipsEditor: true,
  calendarView: true,
  templates: true,
  adminOps: true,
});

export function getFlags(): FeatureFlags {
  return DEFAULT_FLAGS;
}
