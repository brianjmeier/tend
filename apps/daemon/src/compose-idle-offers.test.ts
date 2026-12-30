import { afterEach, expect, test } from "bun:test";

import { NONE } from "../../../packages/programs/src/index";
import {
  isProjectQuestion,
  type LiveLine,
  type QueuedSay,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { fakeSecretStore } from "./settings/fake";
import { offerWords } from "./idle-offers/index";
import {
  buildersAtHome,
  buildersInWorld,
  cleanupScratch,
  dataLinesOf,
  firstData,
  kindOfBody,
  linesOf,
  nameOn,
  rowsOf,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  startUnder,
  stateValuesOf,
  staticRealRolesCode,
  tendyToken,
  until,
  type Daemon,
  type Restarting,
} from "./test-support/compose-harness";

const MINUTE_MS = 60_000;

const liveQueueOf = async (
  daemon: Daemon,
  tendy: TendyId,
): Promise<readonly QueuedSay[]> => {
  const response = await fetch("http://tend/v1/live", {
    unix: daemon.socket,
    method: "POST",
    headers: { authorization: `Bearer ${daemon.app}` },
    body: JSON.stringify({ tendy, since: null }),
  });
  const lines = dataLinesOf(response.body!);
  try {
    const stand = JSON.parse(await lines.next()) as LiveLine;
    return stand.kind === "stand" ? stand.queued : [];
  } finally {
    await lines.close();
  }
};

afterEach(cleanupScratch);

test("a Builder idle for an hour with nothing to wait for is offered to the Tendy it grows under, which reads it once, and a restart does not tell it again", async () => {
  const first = await buildersAtHome();
  await until(
    () => linesOf(first),
    (lines) =>
      lines.find((one) => one.id === first.builder)?.state.kind === "idle",
  );
  const words = offerWords([await nameOn(first, first.builder)]);
  const heard = async (daemon: Restarting): Promise<number> =>
    (await rowsOf(daemon, first.home)).filter((row) =>
      JSON.stringify(row).includes(words),
    ).length;
  const passes = async (daemon: Restarting, minutes: number) => {
    for (let left = minutes; left > 0; left -= 1) {
      daemon.clock.advance(MINUTE_MS);
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
    }
  };
  await passes(first, 30);
  const early = await heard(first);
  const answersItsProject = async (): Promise<void> => {
    const asks = await rpcAnswer(first, "asks.list", first.app, {});
    for (const { id, version } of asks.filter(isProjectQuestion))
      await rpcAnswer(first, "asks.answer", first.app, {
        ask: id,
        version,
        replies: [{ kind: "picked", labels: ["Leave them out"], words: "" }],
      });
  };
  await until(
    async () => {
      first.clock.advance(MINUTE_MS);
      await answersItsProject();
      return await heard(first);
    },
    (count) => count > 0,
  );
  await first.stop();
  const again = await first.restart();
  await passes(again, 90);
  const after = await heard(again);
  await again.stop();
  expect([early, after]).toEqual([0, 1]);
});

test("a Builder started over counts as idle from then, not from the day it was started, and still does after a restart", async () => {
  const first = await buildersAtHome();
  const activeAt = async (daemon: Restarting): Promise<number> =>
    Date.parse(
      (await firstData(daemon)).data.tendies.find(
        (one) => one.id === first.builder,
      )!.activeAt,
    );
  first.clock.advance(5 * 60 * MINUTE_MS);
  const over = await rpc(first, "tendies.startOver", first.app, {
    tendy: first.builder,
  });
  const at = first.clock.now();
  const before = await activeAt(first);
  await first.stop();
  const again = await first.restart();
  const after = await activeAt(again);
  await again.stop();
  expect([kindOfBody(over.body), before, after]).toEqual(["done", at, at]);
});

test("a Builder you stopped that still has another's mail kept for it is not offered, and one beside it with nothing kept is", async () => {
  const daemon = await buildersAtHome();
  const other = await startUnder(daemon, "builder", daemon.home);
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  await rpc(daemon, "tendies.stop", daemon.app, { tendy: daemon.builder });
  const mailed = await rpcAnswer(daemon, "tools.call", token, {
    call: "messages.mail",
    input: { to: daemon.builder, body: "The shelf is up." },
  });
  const offered = await until(
    async () => {
      daemon.clock.advance(MINUTE_MS);
      const kept = (await stateValuesOf(daemon)).get("roster/idle-offers");
      return Object.keys((kept ?? {}) as Record<string, string>);
    },
    (tendies) => tendies.length > 0,
  );
  await daemon.stop();
  expect([mailed.kind, offered]).toEqual(["queued", [other]]);
});

test("a Builder that cannot start, with another's mail kept for it, is not offered and its chat shows the mail, until it starts and reads it", async () => {
  const refusing = { current: false };
  const first = await buildersInWorld(
    await scratch(),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => ({
      ...world,
      files: {
        ...world.files,
        writeAtomic: async (path, bytes) => {
          if (refusing.current && path.endsWith("guidance.md"))
            throw new Error("the disk is full");
          return world.files.writeAtomic(path, bytes);
        },
      },
    }),
  );
  const other = await startUnder(first, "builder", first.home);
  await first.stop();
  const daemon = await first.restart();
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy: other,
    words: "go on",
    id: sayOf("go on"),
    goes: "now",
    files: [],
    pointed: [],
  });
  const token = tendyToken(daemon, daemon.program.launches().length - 1);
  refusing.current = true;
  const mailed = await rpcAnswer(daemon, "tools.call", token, {
    call: "messages.mail",
    input: { to: first.builder, body: "The shelf is up." },
  });
  for (let minutes = 0; minutes < 150; minutes += 1) {
    daemon.clock.advance(MINUTE_MS);
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  const offered = Object.keys(
    ((await stateValuesOf(daemon)).get("roster/idle-offers") ?? {}) as Record<
      string,
      string
    >,
  );
  const kept = await liveQueueOf(daemon, first.builder);
  refusing.current = false;
  await rpc(daemon, "tendies.say", daemon.app, {
    tendy: first.builder,
    words: "carry on",
    id: sayOf("carry on"),
    goes: "now",
    files: [],
    pointed: [],
  });
  await until(
    () => rowsOf(daemon, first.builder),
    (rows) => JSON.stringify(rows).includes("The shelf is up."),
  );
  const after = await until(
    () => liveQueueOf(daemon, first.builder),
    (queued) => queued.length === 0,
  );
  await daemon.stop();
  expect([
    mailed.kind,
    [first.builder, other].map((one) => offered.includes(one)),
    kept.map(({ words, waits }) => [words, waits]),
    after,
  ]).toEqual([
    "queued",
    [false, true],
    [["The shelf is up.", { kind: "held", waitsFor: "this agent to start" }]],
    [],
  ]);
});
