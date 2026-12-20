import { describe, expect, test } from "bun:test";

import {
  fakeWorld,
  FAKE_START,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import type { Lock } from "../../../packages/world/src/index";
import { holderLine } from "../../daemon/src/state/holder";
import { TAKE_OVER_MS } from "../../daemon/src/machines/take-over";
import { stopHere, type Said, type Signals } from "./stop";

const STATE = "/far/state";
const LOCK = `${STATE}/writer.lock`;
const HELPER = holderLine({
  pid: 99,
  words: "the tend helper's stop with pid 99",
});

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
};

const holding = async (fake: FakeWorld, pid: number): Promise<Lock> => {
  const taken = await fake.world.files.lock(
    LOCK,
    holderLine({ pid, words: `the tend daemon with pid ${pid}` }),
  );
  if (taken.kind !== "locked") throw new Error("the lock was held already");
  return taken.lock;
};

type Sent = { readonly asked: number[]; readonly killed: number[] };

const signalling = (
  onAsk: (pid: number) => void,
  onKill: (pid: number) => void,
): Sent & { readonly signals: Signals } => {
  const asked: number[] = [];
  const killed: number[] = [];
  return {
    asked,
    killed,
    signals: {
      ask: (pid) => {
        asked.push(pid);
        onAsk(pid);
      },
      kill: (pid) => {
        killed.push(pid);
        onKill(pid);
      },
    },
  };
};

const passing = async (
  fake: FakeWorld,
  ms: number,
  over: Promise<Said>,
): Promise<Said> => {
  let answer: Said | null = null;
  void over.then((said) => {
    answer = said;
  });
  for (let gone = 0; gone <= ms && answer === null; gone += 100) {
    await settle();
    fake.clock.advance(100);
  }
  await settle();
  if (answer === null) throw new Error("the stop did not answer");
  return answer;
};

const NEVER = (): void => {};

describe("the helper's stop job stops the daemon that holds a state folder, whether or not that daemon answers its link", () => {
  test("the pid named in the lock is asked to stop, and the job answers stopped once the lock is free", async () => {
    const fake = fakeWorld(FAKE_START);
    const lock = await holding(fake, 4242);
    const sent = signalling(() => void lock.release(), NEVER);
    expect(
      await passing(
        fake,
        1_000,
        stopHere(
          fake.world,
          STATE,
          { kind: "ask" },
          sent.signals,
          HELPER,
          TAKE_OVER_MS,
        ),
      ),
    ).toEqual({ code: 0, stdout: "stopped\n", stderr: "" });
    expect([sent.asked, sent.killed]).toEqual([[4242], []]);
    expect((await fake.world.files.lock(LOCK, "after")).kind).toBe("locked");
  });

  test("a folder no daemon ever held answers that nothing was running, and makes no lock there", async () => {
    const fake = fakeWorld(FAKE_START);
    const sent = signalling(NEVER, NEVER);
    expect(
      await stopHere(
        fake.world,
        STATE,
        { kind: "ask" },
        sent.signals,
        HELPER,
        TAKE_OVER_MS,
      ),
    ).toEqual({ code: 0, stdout: "nothing-running\n", stderr: "" });
    expect([
      sent.asked,
      (await fake.world.files.kind(LOCK)).kind,
      (await fake.world.files.kind(STATE)).kind,
    ]).toEqual([[], "missing", "missing"]);
  });

  test("a lock left free by a daemon that ended answers that nothing was running, and nobody is signalled", async () => {
    const fake = fakeWorld(FAKE_START);
    await (await holding(fake, 4242)).release();
    const sent = signalling(NEVER, NEVER);
    expect(
      await stopHere(
        fake.world,
        STATE,
        { kind: "ask" },
        sent.signals,
        HELPER,
        TAKE_OVER_MS,
      ),
    ).toEqual({ code: 0, stdout: "nothing-running\n", stderr: "" });
    expect([sent.asked, sent.killed]).toEqual([[], []]);
  });

  test("a daemon that ignores the ask is still held after the take-over's wait, and the job names its pid", async () => {
    const fake = fakeWorld(FAKE_START);
    await holding(fake, 4242);
    const sent = signalling(NEVER, NEVER);
    const said = await passing(
      fake,
      TAKE_OVER_MS + 1_000,
      stopHere(
        fake.world,
        STATE,
        { kind: "ask" },
        sent.signals,
        HELPER,
        TAKE_OVER_MS,
      ),
    );
    expect(said).toEqual({
      code: 3,
      stdout: "still-held 4242\n",
      stderr: `the daemon with pid 4242 was asked to stop and still holds ${STATE} after ${TAKE_OVER_MS / 1000} s\n`,
    });
    expect([sent.asked, sent.killed]).toEqual([[4242], []]);
  });

  test("killing names the pid to kill: its process group is killed and the job answers stopped once the lock is free", async () => {
    const fake = fakeWorld(FAKE_START);
    const lock = await holding(fake, 4242);
    const sent = signalling(NEVER, () => void lock.release());
    expect(
      await passing(
        fake,
        1_000,
        stopHere(
          fake.world,
          STATE,
          { kind: "kill", pid: 4242 },
          sent.signals,
          HELPER,
          TAKE_OVER_MS,
        ),
      ),
    ).toEqual({ code: 0, stdout: "stopped\n", stderr: "" });
    expect([sent.asked, sent.killed]).toEqual([[], [4242]]);
  });

  test("killing a pid that no longer holds the folder kills nothing and names the pid that holds it now", async () => {
    const fake = fakeWorld(FAKE_START);
    await holding(fake, 5151);
    const sent = signalling(NEVER, NEVER);
    const said = await stopHere(
      fake.world,
      STATE,
      { kind: "kill", pid: 4242 },
      sent.signals,
      HELPER,
      TAKE_OVER_MS,
    );
    expect(said).toEqual({
      code: 3,
      stdout: "still-held 5151\n",
      stderr: `${STATE} is held by the daemon with pid 5151, not 4242, so nothing was killed\n`,
    });
    expect(sent.killed).toEqual([]);
  });

  test("a lock whose holder names no pid is refused in words, and nobody is signalled", async () => {
    const fake = fakeWorld(FAKE_START);
    await fake.world.files.lock(LOCK, "someone");
    const sent = signalling(NEVER, NEVER);
    expect(
      await stopHere(
        fake.world,
        STATE,
        { kind: "ask" },
        sent.signals,
        HELPER,
        TAKE_OVER_MS,
      ),
    ).toEqual({
      code: 1,
      stdout: "",
      stderr: `${STATE} is held by someone, which names no pid to stop\n`,
    });
    expect([sent.asked, sent.killed]).toEqual([[], []]);
  });
});
