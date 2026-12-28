import { afterEach, expect, test } from "bun:test";
import type { Json } from "../../../packages/protocol/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { KEPT_TOOLKITS } from "./settings/kept-toolkits";
import { TOOL_RENAMES } from "./settings/renamed-toolkits";
import { openWriter, type PartKey } from "./state/index";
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

const legacyHome = async (upgrade: PartKey, id: string, value: Json) => {
  const first = await buildersAtHome();
  try {
    const written = await rpcAnswer(first, "settings.write", first.app, {
      tendy: first.home,
      id,
      path: [],
      value,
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
    await opened.writer.commit(() => new Map([[upgrade, null]]));
  } finally {
    await opened.writer.close();
  }
  return { tendy: first.home, daemon: await first.restart() };
};

test("a legacy Home keeps tunnels and receives the upgrade notice on its next turn", async () => {
  const { daemon, tendy } = await legacyHome(
    KEPT_TOOLKITS,
    "tunnels.host",
    "work.example",
  );
  try {
    const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
    expect(
      rows.find((row) => row.setting.id === "tunnels.host")?.setting.value,
    ).toBe("work.example");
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

test("a Home that kept a refusal of garden.startOnce holds it for garden.start after the update, and is told once of the new name", async () => {
  const refusing = (tool: string): Json => [
    {
      says: "Nobody starts a Tendy.",
      grants: { kind: "refuse", on: "tool", pattern: `${tool} *` },
      role: null,
      until: "2099-01-01T00:00:00.000Z",
    },
  ];
  const { daemon: updated, tendy } = await legacyHome(
    TOOL_RENAMES[0]!.done,
    "safety-rules.decisions",
    refusing("garden.startOnce"),
  );
  let daemon: Restarting = updated;
  try {
    daemon = await daemon.restart();
    const rows = await rpcAnswer(daemon, "settings.list", daemon.app, {});
    expect(
      rows.find((row) => row.setting.id === "safety-rules.decisions")?.setting
        .value,
    ).toEqual(refusing("garden.start"));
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
        row.words.includes("renamed the tool garden.startOnce to garden.start"),
    );
    expect(notices).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
});
