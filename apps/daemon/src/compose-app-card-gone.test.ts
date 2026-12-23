import { afterEach, describe, expect, test } from "bun:test";
import type { Json, TendyId } from "../../../packages/protocol/src/index";
import {
  cleanupScratch,
  FAKE_REPO,
  homeOf,
  linkedPairOn,
  listedOn,
  mcpCalled,
  realBuild,
  rpc,
  rpcAnswer,
  SDK,
  shaping,
  startOn,
  tendyToken,
  unshaped,
  until,
  writtenAtHome,
} from "./test-support/compose-harness";
import { codeWithComputer, playedMacApp } from "./test-support/compose-mac";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

/** A garden on one of the machines, whose card is raised by one Tendy in it while another waits for it, or by its own Tendy alone. */
const waitingIn = async (
  machine: "local" | "devbox",
  who: "two inside" | "its own",
) => {
  const code = await codeWithComputer();
  const { inApp } = playedMacApp();
  shaping.world = (world, on) => (on.kind === "dialing" ? inApp(world) : world);
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  const { home } = pair;
  const root = await homeOf(home);
  await writtenAtHome(home, "roles.carry", [
    { role: "builder", toolkit: "computer" },
  ]);
  const daemon = () => (machine === "local" ? home : pair.far());
  const starts = async (parent: TendyId) => {
    const tendy = await startOn(home, parent, machine, "yolo");
    if (machine === "devbox") await listedOn(home, tendy);
    const token = tendyToken(daemon(), daemon().program.launches().length - 1);
    const looks = () =>
      mcpCalled(daemon(), token, "computer_look", { window: 7 });
    return { tendy, looks };
  };
  const shop = await starts(root);
  const isAlone = who === "its own";
  const raiser = isAlone ? shop : await starts(shop.tendy);
  const second = isAlone ? shop : await starts(shop.tendy);
  for (const one of [raiser, second])
    expect(JSON.stringify(await one.looks())).toContain("A card asks them now");
  const cards = async () =>
    (await rpcAnswer(home, "asks.list", home.app, {})).filter((one) =>
      one.key?.startsWith("allow "),
    );
  const [card] = await cards();
  return {
    pair,
    shop,
    raiser,
    second,
    cards,
    ends: async (tendy: TendyId) => {
      const ended = await rpcAnswer(home, "tendies.end", home.app, {
        tendy,
        why: "done",
      });
      expect(ended).toMatchObject({ kind: "done" });
    },
    allows: () =>
      rpc(home, "asks.answer", home.app, {
        ask: card!.id,
        version: card!.version,
        replies: [{ kind: "picked", labels: ["Allow"], words: "" }],
      }),
    kept: async (): Promise<Json> =>
      (await rpcAnswer(home, "settings.listHere", home.app, {})).find(
        (one) => String(one.setting.id) === "overlay.allowed",
      )!.setting.value,
    heard: () =>
      daemon()
        .program.deliveries()
        .map((one) => one.text)
        .join("\n"),
  };
};

test("a card for a garden of a linked machine closes when that machine is unlinked", async () => {
  const w = await waitingIn("devbox", "two inside");
  const { home } = w.pair;
  try {
    const unlinked = await rpcAnswer(home, "settings.writeHere", home.app, {
      id: "machines.linked",
      path: [],
      value: {},
    });
    expect(unlinked.kind).toBe("done");
    await until(w.cards, (cards) => cards.length === 0);
    expect(await w.kept()).toEqual([]);
  } finally {
    await w.pair.stop();
  }
});

describe.each(["local", "devbox"] as const)(
  "a card of a garden on %s",
  (on) => {
    test("closes when the Tendy that raised it ends, and whoever waits hears so and may ask again", async () => {
      const w = await waitingIn(on, "two inside");
      try {
        await w.ends(w.raiser.tendy);
        await until(w.cards, (cards) => cards.length === 0);
        await until(
          async () => w.heard(),
          (words) =>
            words.includes('The card that asked about "Notes" is gone'),
        );
        expect((await w.allows()).status).not.toBe(200);
        expect(await w.kept()).toEqual([]);
        expect(JSON.stringify(await w.second.looks())).toContain(
          "A card asks them now",
        );
        expect(await w.cards()).toHaveLength(1);
      } finally {
        await w.pair.stop();
      }
    });

    test("is not answered with a yes once its garden has ended", async () => {
      const w = await waitingIn(on, "its own");
      try {
        await w.ends(w.shop.tendy);
        await w.allows();
        await until(w.cards, (cards) => cards.length === 0);
        expect(await w.kept()).toEqual([]);
      } finally {
        await w.pair.stop();
      }
    });
  },
);
