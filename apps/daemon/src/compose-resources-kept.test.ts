import { afterEach, expect, test } from "bun:test";

import {
  heldLeasesKey,
  lockedBoard,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { boardKey } from "./boards/index";
import { LEASE_LISTS_TURNED } from "./boards/lease-lists";
import { openWriter } from "./state/index";
import {
  buildersAtHome,
  cleanupScratch,
  rpcAnswer,
  startBuilder,
  stateValuesOf,
  until,
  type Daemon,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const HELD = { devbox: { at: 1, kinds: [] } };

const stored = async (daemon: Daemon, garden: TendyId): Promise<Json | null> =>
  (
    await rpcAnswer(daemon, "stored.read", daemon.app, {
      key: heldLeasesKey(garden),
    })
  ).value;

const store = (daemon: Daemon, garden: TendyId) =>
  rpcAnswer(daemon, "stored.write", daemon.app, {
    key: heldLeasesKey(garden),
    value: HELD,
  });

test("archiving a garden drops its last-held leases and leaves another's", async () => {
  const daemon = await buildersAtHome();
  try {
    const [gone, stays] = [
      await startBuilder(daemon),
      await startBuilder(daemon),
    ];
    await store(daemon, gone);
    await store(daemon, stays);
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: gone,
      why: "done",
    });
    expect(
      await until(
        () => stored(daemon, gone),
        (value) => value === null,
      ),
    ).toBeNull();
    expect(await stored(daemon, stays)).toEqual(HELD);
  } finally {
    await daemon.stop();
  }
});

test("deleting a garden takes its board out of what the turn to Resources kept, and any last-held leases, and leaves the others'", async () => {
  const first = await buildersAtHome();
  const [gone, stays] = [await startBuilder(first), await startBuilder(first)];
  await first.stop();
  const listed = lockedBoard({
    id: "board.garden",
    regions: [
      {
        id: "databases",
        title: "Databases",
        component: "bound-list",
        source: { name: "databases.leases", params: {} },
      },
    ],
  }) as unknown as Json;
  const opened = await openWriter(
    realWorld(),
    `${first.under}/state`,
    "boards from before Resources",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  await opened.writer.commit(
    () =>
      new Map<ReturnType<typeof boardKey>, Json | null>([
        [LEASE_LISTS_TURNED, null],
        [boardKey(gone), listed],
        [boardKey(stays), listed],
      ]),
  );
  await opened.writer.close();
  const daemon = await first.restart();
  try {
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: gone,
      why: "done",
    });
    await rpcAnswer(daemon, "tendies.forget", daemon.app, { tendy: gone });
    const parts = await stateValuesOf(daemon);
    expect(parts.get(LEASE_LISTS_TURNED)).toEqual({
      [boardKey(stays)]: listed,
    });
    expect([...parts.keys()].filter((key) => key.includes(gone))).toEqual([]);
  } finally {
    await daemon.stop();
  }
});
