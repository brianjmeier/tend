import { afterEach, describe, expect, test } from "bun:test";

import type { Answer, TendyId } from "../../../packages/protocol/src/index";
import { CHOICE_WAIT_MS } from "./boot/revive";
import {
  ACCEPTANCE,
  bothRead,
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  imported,
  leapedFor,
  linkedPair,
  linkedPairOn,
  listedOn,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  setHomeAutomations,
  startOn,
  until,
  type Daemon,
  type Severable,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const CONTINUED = "Continue the interrupted work.";

const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
  (
    (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
      kind: string;
    }
  ).kind;

const working = async (daemon: Daemon, tendy: TendyId): Promise<void> => {
  daemon.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy,
    words: "build the shelf",
    id: sayOf("build the shelf"),
    goes: "now",
    files: [],
    pointed: [],
  });
  await until(
    () => rowsOf(daemon, tendy),
    (rows) => rows.some((row) => row.kind === "agent"),
  );
};

type Seen = {
  readonly launched: number;
  readonly told: number;
  readonly state: string;
};

const seenOn = async (daemon: Daemon, tendy: TendyId): Promise<Seen> => ({
  launched: daemon.program.launches().length,
  told: (await rowsOf(daemon, tendy)).filter(
    (row) => row.kind === "mail" && row.words === CONTINUED,
  ).length,
  state: await stateOf(daemon, tendy),
});

const CARRIED_ON: Seen = { launched: 1, told: 1, state: "idle" };

const LEFT: Seen = { launched: 0, told: 0, state: "stoppedByDaemon" };

const settles = async (pair: Severable): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await bothRead(pair);
};

const cutOn = async (
  heard: "on" | "off",
): Promise<{ readonly pair: Severable; readonly far: TendyId }> => {
  const pair = await linkedPair("yolo");
  await setHomeAutomations(pair.home, heard);
  const home = await homeOf(pair.home);
  const far = await startOn(pair.home, home, "devbox", "yolo");
  await listedOn(pair.home, far);
  await settles(pair);
  await working(pair.far(), far);
  return { pair, far };
};

describe("a turn cut on a linked machine, whose garden takes Automations from Home", () => {
  test("stays stopped when Home turned them off and the machine had heard so", async () => {
    const { pair, far } = await cutOn("on");
    try {
      await setHomeAutomations(pair.home, "off");
      await settles(pair);
      const again = await pair.restartFar();
      await settles(pair);
      expect(await seenOn(again, far)).toEqual(LEFT);
    } finally {
      await pair.stop();
    }
  });

  test("stays stopped when Home turned them off right before the restart, or while the link was down", async () => {
    const seen: Seen[] = [];
    for (const link of ["up", "down"]) {
      const { pair, far } = await cutOn("on");
      try {
        if (link === "down") await pair.cut();
        await setHomeAutomations(pair.home, "off");
        const again = await pair.restartFar();
        if (link === "down") pair.mend();
        await settles(pair);
        seen.push(await seenOn(again, far));
      } finally {
        await pair.stop();
      }
    }
    expect(seen).toEqual([LEFT, LEFT]);
  });

  test("goes on when Home turned them on while the link was down", async () => {
    const { pair, far } = await cutOn("off");
    try {
      await pair.cut();
      await setHomeAutomations(pair.home, "on");
      const again = await pair.restartFar();
      pair.mend();
      await until(
        async () => {
          await bothRead(pair);
          return seenOn(again, far);
        },
        (seen) => seen.told > 0 && seen.state === "idle",
      );
      expect(await seenOn(again, far)).toEqual(CARRIED_ON);
    } finally {
      await pair.stop();
    }
  });

  test("with Home out of reach waits a minute, then goes by the last choice heard", async () => {
    const seen: (readonly Seen[])[] = [];
    for (const heard of ["on", "off"] as const) {
      const { pair, far } = await cutOn(heard);
      try {
        await pair.cut();
        const again = await pair.restartFar();
        await leapedFor(pair.clock, CHOICE_WAIT_MS - 15_000);
        const before = await seenOn(again, far);
        await leapedFor(pair.clock, 30_000);
        if (heard === "on")
          await until(
            () => seenOn(again, far),
            (now) => now.told > 0 && now.state === "idle",
          );
        seen.push([before, await seenOn(again, far)]);
      } finally {
        await pair.stop();
      }
    }
    expect(seen).toEqual([
      [LEFT, CARRIED_ON],
      [LEFT, LEFT],
    ]);
  });

  test("meanwhile the machine serves, and a person's Continue carries it on at once and once", async () => {
    const { pair, far } = await cutOn("on");
    try {
      await pair.cut();
      const again = await pair.restartFar();
      const pressed: Answer = await rpcAnswer(
        again,
        "tendies.continue",
        again.app,
        { tendy: far },
      );
      await until(
        () => seenOn(again, far),
        (now) => now.told > 0 && now.state === "idle",
      );
      await leapedFor(pair.clock, CHOICE_WAIT_MS + 15_000);
      expect([pressed.kind, await seenOn(again, far)]).toEqual([
        "done",
        CARRIED_ON,
      ]);
    } finally {
      await pair.stop();
    }
  });

  test("a daemon stopped while it waits brings nothing back and reports nothing, and the next start decides", async () => {
    const { pair, far } = await cutOn("on");
    try {
      await pair.cut();
      const waiting = await pair.restartFar();
      await leapedFor(pair.clock, 15_000);
      const before = await seenOn(waiting, far);
      const reports = pair.reports.length;
      const again = await pair.restartFar();
      pair.mend();
      await until(
        async () => {
          await bothRead(pair);
          return seenOn(again, far);
        },
        (seen) => seen.told > 0 && seen.state === "idle",
      );
      expect([
        before,
        waiting.program.launches().length,
        pair.reports.slice(reports),
        await seenOn(again, far),
      ]).toEqual([LEFT, 0, [], CARRIED_ON]);
    } finally {
      await pair.stop();
    }
  });

  test("the same holds on the machine you sit at when Home runs on a linked one", async () => {
    const pair = await linkedPairOn(
      ACCEPTANCE,
      () => imported,
      FAKE_REPO,
      "yolo",
      "devbox",
    );
    try {
      await setHomeAutomations(pair.far(), "on");
      const home = await homeOf(pair.far());
      const near = await startOn(pair.home, home, "local", "yolo");
      await settles(pair);
      await working(pair.home, near);
      await pair.cut();
      await setHomeAutomations(pair.far(), "off");
      const again = await pair.restartHome();
      pair.mend();
      await settles(pair);
      expect(await seenOn(again, near)).toEqual(LEFT);
    } finally {
      await pair.stop();
    }
  });
});
