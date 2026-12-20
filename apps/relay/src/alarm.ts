import type { RelayClock } from "./core";

export type AlarmStorage = {
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
};

export type AlarmTimers = RelayClock & {
  alarm(): Promise<void>;
  settled(): Promise<void>;
};

type Scheduled = { readonly at: number; readonly run: () => void };

export const alarmTimers = (
  storage: AlarmStorage,
  now: () => number,
  sweep: () => void,
  report: (error: unknown) => void,
): AlarmTimers => {
  const scheduled = new Map<number, Scheduled>();
  let nextId = 1;
  let arming: Promise<void> = Promise.resolve();
  let armedAt: number | null = null;

  const arm = (): void => {
    const times = [...scheduled.values()].map((entry) => entry.at);
    const earliest = times.length === 0 ? null : Math.min(...times);
    arming = arming
      .then(async () => {
        if (earliest === armedAt) return;
        await (earliest === null
          ? storage.deleteAlarm()
          : storage.setAlarm(earliest));
        armedAt = earliest;
      })
      .catch(report);
  };

  return {
    now,
    setTimeout: (callback, delayMs) => {
      const id = nextId;
      nextId += 1;
      scheduled.set(id, { at: now() + delayMs, run: callback });
      arm();
      return id;
    },
    clearTimeout: (handle) => {
      if (typeof handle === "number") scheduled.delete(handle);
      arm();
    },
    alarm: async () => {
      arming = arming.then(() => {
        armedAt = null;
      });
      sweep();
      const at = now();
      const due = [...scheduled.entries()].filter(
        ([, entry]) => entry.at <= at,
      );
      for (const [id, entry] of due) {
        scheduled.delete(id);
        entry.run();
      }
      arm();
      await arming;
    },
    settled: () => arming,
  };
};
