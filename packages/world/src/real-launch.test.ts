import { expect, test } from "bun:test";
import { FAKE_START, fakeWorld, manualClock } from "./fake";
import { command, thrownWords } from "./index";
import { behindTend, killUntilGone } from "./real-launch";

test("a copy macOS lost the first kills of is killed again until it is gone", () => {
  let lost = 2;
  let alive = true;
  killUntilGone(
    () => {
      if (lost === 0) alive = false;
      else lost -= 1;
    },
    () => !alive,
  );
  expect(alive).toBe(false);
});

test("starts as Tend itself does, and says why, where taskpolicy is missing or refuses", async () => {
  for (const [exit, stderr, why] of [
    [{ kind: "code", code: 64 }, "illegal option", "illegal option"],
    [{ kind: "not-started", why: "it is gone" }, "", "it is gone"],
  ] as const) {
    const told: string[] = [];
    const fake = fakeWorld(FAKE_START);
    const run = async () => ({
      exit,
      stdout: new Uint8Array(),
      stderr: new TextEncoder().encode(stderr),
    });
    const launch = await behindTend(
      { clock: fake.clock, processes: { ...fake.world.processes, run } },
      () => () => 0,
      (_what, error) => told.push(thrownWords(error)),
    );
    expect(launch(command("/bin/echo", ["still"], "/"))).toEqual([
      "/bin/echo",
      "still",
    ]);
    expect(told).toEqual([why]);
  }
});

test("is held back all the same where taskpolicy does not answer in time", async () => {
  const clock = manualClock(FAKE_START);
  const ended: unknown[] = [];
  const told: string[] = [];
  const holding = behindTend(
    {
      clock,
      processes: {
        ...fakeWorld(FAKE_START).world.processes,
        run: (_, signal) =>
          new Promise((_, reject) =>
            signal!.addEventListener("abort", () => {
              ended.push("ended");
              reject(signal!.reason);
            }),
          ),
      },
    },
    () => () => 0,
    (_what, error) => told.push(thrownWords(error)),
  );
  clock.advance(5_000);
  const launch = await holding;
  expect(launch(command("/bin/echo", [], "/")).slice(0, 3)).toEqual([
    "/usr/sbin/taskpolicy",
    "-c",
    "utility",
  ]);
  expect([ended, told]).toEqual([["ended"], []]);
});
