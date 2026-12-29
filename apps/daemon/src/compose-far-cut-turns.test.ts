import { afterEach, describe, expect, test } from "bun:test";

import type { TendyId } from "../../../packages/protocol/src/index";
import {
  ACCEPTANCE,
  bothRead,
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  imported,
  linkedPair,
  linkedPairOn,
  listedOn,
  rowsOf,
  rpc,
  sayOf,
  setHomeListeners,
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

const settles = async (pair: Severable): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1) await bothRead(pair);
};

const cutOn = async (
  heard: "on" | "off",
): Promise<{ readonly pair: Severable; readonly far: TendyId }> => {
  const pair = await linkedPair("yolo");
  await setHomeListeners(pair.home, heard);
  const home = await homeOf(pair.home);
  const far = await startOn(pair.home, home, "devbox", "yolo");
  await listedOn(pair.home, far);
  await settles(pair);
  await working(pair.far(), far);
  return { pair, far };
};

const resumed = (daemon: Daemon, tendy: TendyId) =>
  until(
    () => seenOn(daemon, tendy),
    (seen) => seen.told > 0 && seen.state === "idle",
  );

describe("a turn cut on a linked machine", () => {
  for (const heard of ["on", "off"] as const) {
    test(`resumes once with listeners ${heard} without waiting for Home`, async () => {
      const { pair, far } = await cutOn(heard);
      try {
        await pair.cut();
        await setHomeListeners(pair.home, heard === "on" ? "off" : "on");
        const again = await pair.restartFar();
        expect(await resumed(again, far)).toEqual(CARRIED_ON);
        pair.mend();
        await settles(pair);
        expect(await seenOn(again, far)).toEqual(CARRIED_ON);
      } finally {
        await pair.stop();
      }
    });
  }

  test("resumes locally with listeners off when Home runs on a linked machine", async () => {
    const pair = await linkedPairOn(
      ACCEPTANCE,
      () => imported,
      FAKE_REPO,
      "yolo",
      "devbox",
    );
    try {
      await setHomeListeners(pair.far(), "off");
      const home = await homeOf(pair.far());
      const near = await startOn(pair.home, home, "local", "yolo");
      await settles(pair);
      await working(pair.home, near);
      await pair.cut();
      const again = await pair.restartHome();
      pair.mend();
      await settles(pair);
      expect(await resumed(again, near)).toEqual(CARRIED_ON);
    } finally {
      await pair.stop();
    }
  });
});
