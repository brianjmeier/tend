import { expect, test } from "bun:test";

import { guard, type Processes, type Seen } from "./dev-guard";

const GUARD = 10;
const DEV = 5;

const computer = (deaf: readonly number[] = []) => {
  const running = new Map<number, Seen>([
    [GUARD, { parent: DEV, started: "noon" }],
    [20, { parent: DEV, started: "noon" }],
    [21, { parent: DEV, started: "noon" }],
    [30, { parent: 1, started: "morning" }],
  ]);
  const sent: string[] = [];
  const on: Processes = {
    look: (pid) => running.get(pid) ?? null,
    signal: (pid, signal) => {
      sent.push(`${signal} ${pid}`);
      if (signal === "SIGKILL" || !deaf.includes(pid)) running.delete(pid);
    },
    pause: () => Promise.resolve(),
  };
  const devGone = (): void => {
    for (const [pid, seen] of running)
      if (seen.parent === DEV) running.set(pid, { ...seen, parent: 1 });
  };
  return { running, sent, on, devGone };
};

test("what dev started is ended once dev is gone, and killed if it does not react", async () => {
  const { sent, on, devGone } = computer([21]);
  const told = async function* () {
    yield "20";
    yield "21";
    devGone();
  };
  await guard(told(), GUARD, on);
  expect(sent).toEqual(["SIGTERM 20", "SIGTERM 21", "SIGKILL 21"]);
});

test("a pid that another program has by now is left alone", async () => {
  const { running, sent, on, devGone } = computer();
  const told = async function* () {
    yield "20";
    running.set(20, { parent: DEV, started: "evening" });
    devGone();
  };
  await guard(told(), GUARD, on);
  expect(sent).toEqual([]);
});

test("nothing that dev did not start is taken, whatever the guard is told", async () => {
  const { sent, on } = computer();
  const told = async function* () {
    yield* ["30", "10", "1", "0", "-20", "", "all"];
  };
  await guard(told(), GUARD, on);
  expect(sent).toEqual([]);
});
