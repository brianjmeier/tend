import { afterEach, expect, test } from "bun:test";
import { realWorld } from "../../../packages/world/src/real";
import { gardenPart, HOME_PART } from "./settings/index";
import { KEPT_LISTENERS } from "./settings/kept-listeners";
import { openWriter } from "./state/index";
import { crossesHome } from "./tendies/home-copy";
import {
  buildersAtHome,
  cleanupScratch,
  rpcAnswer,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const current = async (daemon: Restarting) => {
  const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
  const row = rows.find(({ setting }) => setting.id === "listeners");
  return [row?.setting.value, row?.chosen];
};

test("new Homes inherit On after a restart and carry that default to another machine", async () => {
  const first = await buildersAtHome();
  const daemon = await first.restart();
  try {
    expect(await current(daemon)).toEqual(["on", false]);
    expect(crossesHome(first.home, KEPT_LISTENERS, true)).toBe(true);
  } finally {
    await daemon.stop();
  }
});

for (const chosen of [null, "off", "on"] as const) {
  test(`an older Home with ${chosen ?? "no choice"} keeps its previous behavior until reset`, async () => {
    const first = await buildersAtHome();
    await first.stop();
    const opened = await openWriter(
      realWorld(),
      `${first.under}/state`,
      "Home before the Listeners default changed",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    try {
      await opened.writer.commit(
        () =>
          new Map([
            [KEPT_LISTENERS, null],
            [HOME_PART, chosen === null ? null : { automations: chosen }],
          ]),
      );
    } finally {
      await opened.writer.close();
    }
    let daemon = await first.restart();
    try {
      expect(await current(daemon)).toEqual([chosen ?? "off", true]);
      const reset = await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: first.home,
        id: "listeners",
        path: [],
        value: null,
      });
      expect(reset.kind).toBe("done");
      daemon = await daemon.restart();
      expect(await current(daemon)).toEqual(["on", false]);
    } finally {
      await daemon.stop();
    }
  });
}

test("an upgrade preserves the previous switch at Home and the opposite choice in a child garden", async () => {
  const first = await buildersAtHome();
  await first.stop();
  const opened = await openWriter(
    realWorld(),
    `${first.under}/state`,
    "before the listener switch rename",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  try {
    await opened.writer.commit(
      () =>
        new Map([
          [HOME_PART, { automations: "off" }],
          [gardenPart(first.builder), { automations: "on" }],
        ]),
    );
  } finally {
    await opened.writer.close();
  }
  const daemon = await first.restart();
  try {
    for (const [tendy, value] of [
      [first.home, "off"],
      [first.builder, "on"],
    ] as const) {
      const rows = await rpcAnswer(daemon, "tendies.settings", daemon.app, {
        tendy,
      });
      expect(rows.find((row) => row.setting.id === "listeners")).toMatchObject({
        chosen: true,
        setting: { label: "Listeners", value },
      });
      expect(rows.some((row) => row.setting.id === "automations")).toBe(false);
    }
  } finally {
    await daemon.stop();
  }
});
