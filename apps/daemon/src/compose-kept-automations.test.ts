import { afterEach, expect, test } from "bun:test";
import { realWorld } from "../../../packages/world/src/real";
import { KEPT_AUTOMATIONS } from "./settings/kept-automations";
import { openWriter } from "./state/index";
import { crossesHome } from "./tendies/home-copy";
import {
  buildersAtHome,
  cleanupScratch,
  rpcAnswer,
  setHomeAutomations,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const current = async (daemon: Restarting) => {
  const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
  const row = rows.find(({ setting }) => setting.id === "automations");
  return [row?.setting.value, row?.chosen];
};

test("new Homes inherit On after a restart and carry that default to another machine", async () => {
  const first = await buildersAtHome();
  const daemon = await first.restart();
  try {
    expect(await current(daemon)).toEqual(["on", false]);
    expect(crossesHome(first.home, KEPT_AUTOMATIONS, true)).toBe(true);
  } finally {
    await daemon.stop();
  }
});

for (const chosen of [null, "off", "on"] as const) {
  test(`an older Home with ${chosen ?? "no choice"} keeps its previous behavior until reset`, async () => {
    const first = await buildersAtHome();
    if (chosen !== null) await setHomeAutomations(first, chosen);
    await first.stop();
    const opened = await openWriter(
      realWorld(),
      `${first.under}/state`,
      "Home before the Automations default changed",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    try {
      await opened.writer.commit(() => new Map([[KEPT_AUTOMATIONS, null]]));
    } finally {
      await opened.writer.close();
    }
    let daemon = await first.restart();
    try {
      expect(await current(daemon)).toEqual([chosen ?? "off", true]);
      const reset = await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: first.home,
        id: "automations",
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
