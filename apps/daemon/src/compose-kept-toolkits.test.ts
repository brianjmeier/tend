import { afterEach, expect, test } from "bun:test";
import { realWorld } from "../../../packages/world/src/real";
import { KEPT_TOOLKITS } from "./settings/kept-toolkits";
import { openWriter } from "./state/index";
import {
  buildersAtHome,
  cleanupScratch,
  mailRows,
  rpcAnswer,
  sayOf,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

test("a new Home that removes databases before its first restart keeps it removed", async () => {
  const first = await buildersAtHome();
  const tendy = first.home;
  let daemon: Restarting = first;
  try {
    for (const [id, value] of [
      ["roles.carry", [{ role: "builder", toolkit: "databases" }]],
      ["databases.cli", "scratch-supabase"],
      ["roles.carry", []],
    ] as const) {
      const answer = await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy,
        id,
        path: [],
        value,
      });
      expect(answer.kind).toBe("done");
    }
    daemon = await daemon.restart();
    const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
    expect(
      rows.find((row) => row.setting.id === "roles.carry")?.setting.value,
    ).toEqual([]);
    expect(daemon.reports).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

const legacyHome = async () => {
  const first = await buildersAtHome();
  try {
    const written = await rpcAnswer(first, "settings.write", first.app, {
      tendy: first.home,
      id: "tunnels.script",
      path: [],
      value: "scratch-tunnel",
    });
    expect(written.kind).toBe("done");
  } finally {
    await first.stop();
  }
  const opened = await openWriter(
    realWorld(),
    `${first.under}/state`,
    "Home before toolkit upgrades",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  try {
    await opened.writer.commit(() => new Map([[KEPT_TOOLKITS, null]]));
  } finally {
    await opened.writer.close();
  }
  return { tendy: first.home, daemon: await first.restart() };
};

test("a legacy Home keeps tunnels and receives the upgrade notice on its next turn", async () => {
  const { daemon, tendy } = await legacyHome();
  try {
    const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
    expect(
      rows.find((row) => row.setting.id === "tunnels.script")?.setting.value,
    ).toBe("scratch-tunnel");
    expect(daemon.reports).toEqual([]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "hello",
      id: sayOf("hello"),
      goes: "now",
      files: [],
      pointed: [],
    });
    const notices = (await mailRows(daemon, tendy)).filter(
      (row) =>
        row.kind === "mail" &&
        row.words.includes("tunnels") &&
        row.words.includes("Roles carry"),
    );
    expect(notices).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
});
