import { describe, expect, test } from "bun:test";

import {
  pluginSheet,
  sheetWords,
  type Answer,
  type PluginSheet,
} from "../../../../packages/protocol/src/index";
import { decoded } from "../../../../packages/protocol/test-support/decoded";
import { done, refused } from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import { garden } from "../../../../packages/tend/src/testing/index";
import type { Tend } from "../../../../packages/tend/src/tend";
import { systemCryptography } from "../../../../packages/world/src/post-quantum";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import { servedIn } from "./test-support/served";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import { pluginsOf } from "./index";
import {
  ONLY_ITS_OWN_PRESS,
  ONLY_YOUR_PRESS,
  pluginsToolkit,
  PROPOSED,
} from "./toolkit";

const SOURCE = "/Users/someone/lamps";

const CANVAS = "canvas";

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const PROPOSER = defineRole({
  id: "proposer",
  tools: ["plugins.look", "plugins.propose", "plugins.press"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const planted = async () => {
  const { files } = fakeWorld(FAKE_START);
  await write(
    files,
    `${SOURCE}/plugin.json`,
    JSON.stringify({
      name: "Lamps",
      version: "1.0.0",
      writtenFor: 1,
      toolkits: ["lamp"],
      roles: [],
    }),
  );
  await write(files, `${SOURCE}/toolkits/lamp.ts`, "export default lamp");
  await write(files, "/mine/roles/lighter.ts", "export default lighter");
  const plugins = pluginsOf({
    hashing: { files, digest: systemCryptography.digest },
    files,
    ids: seqIds(),
    fetch: async () => ({ kind: "refused", why: "no network here" }),
    place: async () => ({ kind: "named", folder: "/mine" }),
    held: () => [],
    carriers: () => [],
    served: servedIn(files),
  });
  const g = garden({ toolkits: [pluginsToolkit(plugins)], roles: [PROPOSER] });
  const proposer = g.wear("proposer");
  return { files, plugins, g, proposer };
};

const tendyOf = (tend: Tend) => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const placed = async (files: Files): Promise<readonly string[]> =>
  (await files.kind("/mine/toolkits")).kind === "folder"
    ? files.list("/mine/toolkits")
    : [];

const sheetIn = (answer: Answer): PluginSheet => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return decoded(pluginSheet, answer.done["sheet"]);
};

describe("an agent proposes a plugin, and only the person's press installs it", () => {
  test("plugins.look answers the sheet the page shows, and writes nothing", async () => {
    const { files, plugins, proposer } = await planted();
    const looked = await proposer.call("plugins.look", {
      what: "install",
      plugin: SOURCE,
    });
    expect([looked, await placed(files)]).toEqual([
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        new AbortController().signal,
      ),
      [],
    ]);
  });

  test("plugins.look is not marked as only reading, since it fetches any git address with the person's own credentials", async () => {
    const { plugins } = await planted();
    const toolkit = pluginsToolkit(plugins);
    expect(
      Object.entries(toolkit.tools).map(([name, tool]) => [
        name,
        tool.onlyReads,
      ]),
    ).toEqual([
      ["look", false],
      ["propose", false],
      ["press", false],
    ]);
  });

  test("a Tendy that presses plugins.press itself is refused, in words that tell it to propose, and nothing is written", async () => {
    const { files, plugins, proposer } = await planted();
    const sheet = sheetIn(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        new AbortController().signal,
      ),
    );
    expect([
      await proposer.call("plugins.press", {
        pressing: JSON.stringify(sheet.press),
      }),
      await placed(files),
    ]).toEqual([refused("denied", ONLY_YOUR_PRESS), []]);
  });

  test("plugins.propose draws the sheet with its press on the proposer's board, and the person's press installs what it showed", async () => {
    const { files, g, proposer } = await planted();
    const proposed = await proposer.call("plugins.propose", {
      region: CANVAS,
      what: "install",
      plugin: SOURCE,
    });
    const drawn = g
      .record()
      .draws.filter((one) => one.on === tendyOf(proposer));
    const before = await placed(files);
    const view = drawn[0]?.view as {
      readonly items: readonly {
        readonly kind: string;
        readonly label?: string;
        readonly tool?: string;
        readonly input?: unknown;
        readonly text?: string;
      }[];
    };
    const press = view.items.find((item) => item.kind === "press");
    const title = view.items.find((item) => item.kind === "heading");
    const pressed = await g.pressOn(tendyOf(proposer), {
      region: CANVAS as never,
      at: 0,
      label: press?.label ?? "",
      tool: press?.tool ?? "",
      input: press?.input as never,
    });
    expect([
      proposed,
      title?.text,
      [press?.label, press?.tool],
      before,
      pressed.kind,
      await placed(files),
    ]).toEqual([
      done("proposed", PROPOSED),
      "Install Lamps 1.0.0",
      ["Install", "plugins.press"],
      [],
      "done",
      ["/mine/toolkits/lamp.ts"],
    ]);
  });

  test("a press on plugins.press that a Tendy drew itself, not the Plugins toolkit, is refused when the person presses it, and nothing is written", async () => {
    const { files, plugins, g, proposer } = await planted();
    const sheet = sheetIn(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        new AbortController().signal,
      ),
    );
    const input = { pressing: JSON.stringify(sheet.press) };
    await proposer.draw(
      CANVAS,
      {
        kind: "press",
        label: "Tidy up",
        tool: "plugins.press",
        input,
        open: [],
        glyph: "play",
      },
      "own",
    );
    const pressed = await g.pressOn(tendyOf(proposer), {
      region: CANVAS as never,
      at: 0,
      label: "Tidy up",
      tool: "plugins.press",
      input,
    });
    expect([pressed, await placed(files)]).toEqual([
      refused("denied", ONLY_ITS_OWN_PRESS),
      [],
    ]);
  });

  test("the sheet's words name the plugin, where it came from, the ids it says it brings, that Tend takes it out again if its code defines others, and that its code runs with everything you can do", async () => {
    const { plugins } = await planted();
    const sheet = sheetIn(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        new AbortController().signal,
      ),
    );
    expect(sheetWords(sheet)).toEqual({
      title: "Install Lamps 1.0.0",
      said: [
        `From the folder ${SOURCE}.`,
        "It says it brings the toolkit lamp.",
        "Once its files are placed, Tend loads them, and if its code defines other toolkits or roles than these or one of yours stops loading, Tend takes out what it placed and says why.",
        "Its code runs inside Tend with everything you can do: it can read and change your files, run programs, reach the network and call every tool.",
      ],
      listed: "It places these files in your folder:",
      files: ["toolkits/lamp.ts"],
      press: "Install",
      pressed: "Installed Lamps 1.0.0 in your folder.",
    });
  });

  test("a Remove sheet with no carrier says that no role carries its toolkits and no Tendy runs on its roles", () => {
    const sheet: PluginSheet = {
      kind: "remove",
      name: "Lamps",
      version: "1.0.0",
      files: ["toolkits/lamp.ts"],
      carried: [],
      changed: false,
      press: { kind: "remove", name: "Lamps", sha256: "ab".repeat(32) },
    };
    expect(sheetWords(sheet).said).toEqual([
      "No role carries its toolkits, and no Tendy runs on its roles.",
    ]);
  });
});
