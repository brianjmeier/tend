import { expect, test } from "bun:test";

import { thrownWords } from "../../../packages/world/src/index";
import { manualClock } from "../../../packages/world/src/fake";
import { alarmTimers, type AlarmStorage } from "./alarm";

const recordingStorage = (): {
  readonly storage: AlarmStorage;
  readonly alarms: Array<number | null>;
} => {
  const alarms: Array<number | null> = [];
  return {
    alarms,
    storage: {
      setAlarm: async (at) => {
        alarms.push(at);
      },
      deleteAlarm: async () => {
        alarms.push(null);
      },
    },
  };
};

test("an alarm after a wake sweeps the routes even when none of the timers is due", async () => {
  const clock = manualClock(0);
  const sweeps: number[] = [];
  const timers = alarmTimers(
    recordingStorage().storage,
    clock.now,
    () => sweeps.push(clock.now()),
    () => {},
  );
  timers.setTimeout(() => {}, 30_000);
  await timers.alarm();
  expect(sweeps).toEqual([0]);
});

test("an alarm runs what is due, keeps what is not, and arms storage only for what is left", async () => {
  const clock = manualClock(0);
  const { storage, alarms } = recordingStorage();
  const ran: string[] = [];
  const timers = alarmTimers(
    storage,
    clock.now,
    () => {},
    () => {},
  );
  timers.setTimeout(() => ran.push("soon"), 1_000);
  timers.setTimeout(() => ran.push("later"), 5_000);
  await timers.settled();
  clock.hold(1_000);
  await timers.alarm();
  expect(ran).toEqual(["soon"]);
  expect(alarms).toEqual([1_000, 5_000]);
  clock.hold(4_000);
  await timers.alarm();
  expect(ran).toEqual(["soon", "later"]);
  expect(alarms).toEqual([1_000, 5_000]);
});

test("each schedule reaches storage in order, and a failed one is reported rather than dropped", async () => {
  const clock = manualClock(0);
  const { storage, alarms } = recordingStorage();
  const failures: string[] = [];
  const failing: AlarmStorage = {
    setAlarm: async (at) => {
      if (at === 5_000) throw new Error("storage is gone");
      await storage.setAlarm(at);
    },
    deleteAlarm: storage.deleteAlarm,
  };
  const timers = alarmTimers(
    failing,
    clock.now,
    () => {},
    (error) => failures.push(thrownWords(error)),
  );
  const late = timers.setTimeout(() => {}, 10_000);
  timers.setTimeout(() => {}, 5_000);
  timers.clearTimeout(late);
  await timers.settled();
  expect(alarms).toEqual([10_000]);
  expect(failures).toEqual(["storage is gone", "storage is gone"]);
});
