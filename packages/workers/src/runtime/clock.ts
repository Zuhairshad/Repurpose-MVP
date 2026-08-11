/**
 * Injectable clock. Real workers use `systemClock`; DST + retry tests build a
 * `createFakeClock(t0)` so they can advance time deterministically without
 * `setTimeout` flakiness.
 */
export interface Clock {
  now(): Date;
  nowMs(): number;
  sleep(ms: number): Promise<void>;
}

export const systemClock: Clock = {
  now: () => new Date(),
  nowMs: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface FakeClock extends Clock {
  advance(ms: number): void;
  set(date: Date): void;
}

export function createFakeClock(start: Date | number = 0): FakeClock {
  let t = typeof start === "number" ? start : start.getTime();
  return {
    now: () => new Date(t),
    nowMs: () => t,
    sleep: async (ms) => {
      t += Math.max(0, ms);
    },
    advance: (ms) => {
      t += ms;
    },
    set: (date) => {
      t = date.getTime();
    },
  };
}
