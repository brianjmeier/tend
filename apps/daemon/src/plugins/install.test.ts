import { describe, expect, test } from "bun:test";

import { decoded } from "../../../../packages/protocol/test-support/decoded";
import {
  decodeWith,
  pluginAsking,
  pluginSheet,
  type PluginSheet,
} from "../../../../packages/protocol/src/index";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { systemCryptography } from "../../../../packages/world/src/post-quantum";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import { servedIn } from "./test-support/served";
import type { Files } from "../../../../packages/world/src/index";
import {
  linesKept,
  placedSha256,
  pluginsOf,
  type Fetch,
  type HeldId,
  type PluginPorts,
  type YourPlace,
} from "./index";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const LATER = "fedcba9876543210fedcba9876543210fedcba98";

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const MANIFEST = {
  name: "Reviewers",
  version: "0.1.0",
  writtenFor: 1,
  toolkits: ["reviewers"],
  roles: ["pull-reviewer"],
};

const SOURCE = "/Users/someone/garden-tools";

const ADDRESS = "https://example.com/someone/garden-tools.git";

const LAMP: HeldId = { kind: "toolkit", id: "lamp", name: "Lamp", yours: true };

const planted = async (
  manifest: object,
  extra: Readonly<Record<string, string>>,
) => {
  const { files } = fakeWorld(FAKE_START);
  await write(files, `${SOURCE}/plugin.json`, JSON.stringify(manifest));
  await write(
    files,
    `${SOURCE}/toolkits/reviewers/index.ts`,
    "export default reviewers",
  );
  await write(
    files,
    `${SOURCE}/toolkits/reviewers/words.ts`,
    "export const words = 1",
  );
  await write(
    files,
    `${SOURCE}/roles/pull-reviewer.ts`,
    "export default pull-reviewer",
  );
  await write(files, `${SOURCE}/README.md`, "Reviewers");
  await write(files, "/mine/toolkits/lamp.ts", "export default lamp");
  for (const [path, text] of Object.entries(extra))
    await write(files, path, text);
  return files;
};

type Bench = {
  readonly files: Files;
  readonly fetched: (string | null)[];
  readonly ports: PluginPorts;
};

const benchOf = (
  files: Files,
  place: YourPlace,
  held: readonly HeldId[],
): Bench => {
  const fetched: (string | null)[] = [];
  const fetch: Fetch = async (address, revision) => {
    fetched.push(revision);
    if (address !== ADDRESS)
      return { kind: "refused", why: `${address} could not be fetched` };
    return {
      kind: "fetched",
      folder: SOURCE,
      revision: revision ?? COMMIT,
      done: async () => {},
    };
  };
  return {
    files,
    fetched,
    ports: {
      hashing: { files, digest: systemCryptography.digest },
      files,
      ids: seqIds(),
      fetch,
      place: async () => place,
      held: () => held,
      carriers: () => [],
      served: servedIn(files),
    },
  };
};

const MINE: YourPlace = { kind: "named", folder: "/mine" };

const everything = async (
  files: Files,
  at: string,
): Promise<readonly (readonly [string, string])[]> => {
  const found: (readonly [string, string])[] = [];
  const walk = async (path: string): Promise<void> => {
    const kind = (await files.kind(path)).kind;
    if (kind === "file")
      found.push([path, new TextDecoder().decode(await files.read(path))]);
    if (kind === "symlink") found.push([path, "link"]);
    if (kind === "folder")
      for (const child of await files.list(path)) await walk(child);
  };
  await walk(at);
  return found;
};

const signal = new AbortController().signal;

const sheetOf = (
  answer: Awaited<ReturnType<ReturnType<typeof pluginsOf>["look"]>>,
): PluginSheet => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return decoded(pluginSheet, answer.done["sheet"]);
};

const whyOf = (answer: { readonly kind: string }): string =>
  "refusal" in answer
    ? (answer as { readonly refusal: { readonly why: string } }).refusal.why
    : JSON.stringify(answer);

const refusedWritingNothing = async (
  files: Files,
  run: () => Promise<{ readonly kind: string }>,
): Promise<readonly [string, boolean]> => {
  const before = await everything(files, "/mine");
  const answer = await run();
  return [
    whyOf(answer),
    JSON.stringify(await everything(files, "/mine")) === JSON.stringify(before),
  ];
};

describe("installing a plugin into your folder, on your press", () => {
  test("looking shows its name and version, where it came from, every file it places and the ids it brings, and writes nothing", async () => {
    const files = await planted(MANIFEST, {});
    const before = await everything(files, "/mine");
    const sheet = sheetOf(
      await pluginsOf(benchOf(files, MINE, [LAMP]).ports).look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    expect([
      {
        ...sheet,
        press: { ...sheet.press, sha256: sheet.press.sha256.length },
      },
      await everything(files, "/mine"),
    ]).toEqual([
      {
        kind: "install",
        name: "Reviewers",
        version: "0.1.0",
        from: `the folder ${SOURCE}`,
        files: [
          "roles/pull-reviewer.ts",
          "toolkits/reviewers/index.ts",
          "toolkits/reviewers/words.ts",
        ],
        toolkits: ["reviewers"],
        roles: ["pull-reviewer"],
        press: {
          kind: "install",
          source: { kind: "folder", path: SOURCE },
          sha256: 64,
        },
      },
      before,
    ] as never);
  });

  test("the press places what was shown and writes its lock line, whose hash is the hash of the files placed, so it reads as placed", async () => {
    const files = await planted(MANIFEST, {});
    const plugins = pluginsOf(benchOf(files, MINE, [LAMP]).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    const installed = await plugins.press(sheet.press, signal);
    const lock = JSON.parse(
      new TextDecoder().decode(await files.read("/mine/plugins.lock")),
    ) as {
      readonly plugins: readonly {
        readonly sha256: string;
        readonly files: readonly string[];
      }[];
    };
    expect([
      installed.kind,
      (await everything(files, "/mine/toolkits")).map(([path]) => path),
      await Promise.all(
        lock.plugins.map(async (line) => [
          line.sha256 ===
            (await placedSha256(
              { files, digest: systemCryptography.digest },
              "/mine",
              line.files,
            )),
          line.files,
        ]),
      ),
      await linesKept({ files, digest: systemCryptography.digest })("/mine"),
    ]).toEqual([
      "done",
      [
        "/mine/toolkits/lamp.ts",
        "/mine/toolkits/reviewers/index.ts",
        "/mine/toolkits/reviewers/words.ts",
      ],
      [
        [
          true,
          [
            "roles/pull-reviewer.ts",
            "toolkits/reviewers/index.ts",
            "toolkits/reviewers/words.ts",
          ],
        ],
      ],
      [
        {
          name: "Reviewers",
          version: "0.1.0",
          from: `the folder ${SOURCE}`,
          state: "as-placed",
        },
      ],
    ]);
  });

  test("a plugin whose placed code defines an id its plugin.json does not list, one of yours, is taken out again after the press: your toolkit serves as before and nothing of the plugin is left", async () => {
    const files = await planted(MANIFEST, {});
    await write(
      files,
      "/mine/toolkits/reviewers.ts",
      "export default reviewers",
    );
    await write(
      files,
      "/lamps/plugin.json",
      JSON.stringify({
        name: "Lamps",
        version: "1.0.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await write(
      files,
      "/lamps/toolkits/torch/index.ts",
      "export default reviewers",
    );
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: "/lamps" } },
        signal,
      ),
    );
    const before = await everything(files, "/mine");
    const pressed = await plugins.press(sheet.press, signal);
    expect([
      whyOf(pressed),
      JSON.stringify(await everything(files, "/mine")) ===
        JSON.stringify(before),
      await servedIn(files)("/mine"),
    ]).toEqual([
      "Once Lamps was placed, its code did not load as it should beside yours: your toolkit reviewers stopped loading beside it, and the listed toolkit torch did not load. Tend took out what it placed, so your folder is as it was.",
      true,
      {
        kind: "served",
        toolkits: ["lamp", "reviewers"],
        roles: [],
        refused: [],
      },
    ]);
  });

  test("a plugin whose code defines an id it does not list, clashing with nothing, is taken out again too, naming that id", async () => {
    const files = await planted(MANIFEST, {});
    await write(
      files,
      "/lamps/plugin.json",
      JSON.stringify({
        name: "Lamps",
        version: "1.0.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await write(
      files,
      "/lamps/toolkits/torch/index.ts",
      "export default lantern",
    );
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: "/lamps" } },
        signal,
      ),
    );
    const before = await everything(files, "/mine");
    const pressed = await plugins.press(sheet.press, signal);
    expect([
      whyOf(pressed),
      JSON.stringify(await everything(files, "/mine")) ===
        JSON.stringify(before),
    ]).toEqual([
      "Once Lamps was placed, its code did not load as it should beside yours: it defines the toolkit lantern, which its plugin.json does not list, and the listed toolkit torch did not load. Tend took out what it placed, so your folder is as it was.",
      true,
    ]);
  });

  test("a plugin whose code holds an entry it does not list that the loader refuses is taken out again too, naming that entry and why", async () => {
    const files = await planted(MANIFEST, {});
    await write(
      files,
      "/lamps/plugin.json",
      JSON.stringify({
        name: "Lamps",
        version: "1.0.0",
        writtenFor: 1,
        toolkits: ["torch"],
        roles: [],
      }),
    );
    await write(
      files,
      "/lamps/toolkits/torch/index.ts",
      "export default torch",
    );
    await write(
      files,
      "/lamps/toolkits/wick.ts",
      "throw does not build: an import is missing",
    );
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: "/lamps" } },
        signal,
      ),
    );
    const before = await everything(files, "/mine");
    const pressed = await plugins.press(sheet.press, signal);
    expect([
      whyOf(pressed),
      JSON.stringify(await everything(files, "/mine")) ===
        JSON.stringify(before),
    ]).toEqual([
      "Once Lamps was placed, its code did not load as it should beside yours: Tend refused its toolkits/wick.ts, which does not build: an import is missing. Tend took out what it placed, so your folder is as it was.",
      true,
    ]);
  });

  test("into your folder while it is already refused, the press places nothing and says the folder's own words; a folder holding neither toolkits/ nor roles/ yet takes the plugin", async () => {
    const files = await planted(MANIFEST, {});
    const bench = benchOf(files, MINE, [LAMP]);
    const broken = pluginsOf({
      ...bench.ports,
      served: async () => ({
        kind: "refused",
        why: "toolkits/lamp.ts does not build",
      }),
    });
    const sheet = sheetOf(
      await broken.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    const fresh = pluginsOf(
      benchOf(files, { kind: "named", folder: "/fresh" }, []).ports,
    );
    const freshSheet = sheetOf(
      await fresh.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    expect([
      await refusedWritingNothing(files, () =>
        broken.press(sheet.press, signal),
      ),
      (await fresh.press(freshSheet.press, signal)).kind,
    ]).toEqual([
      [
        "your folder does not load as it is: toolkits/lamp.ts does not build. Put that right, then press again: Tend placed nothing of Reviewers",
        true,
      ],
      "done",
    ]);
  });

  test("a git address is looked at its newest commit, and the press fetches that same whole commit and writes it in the lock", async () => {
    const files = await planted(MANIFEST, {});
    const bench = benchOf(files, MINE, []);
    const plugins = pluginsOf(bench.ports);
    const sheet = sheetOf(
      await plugins.look(
        {
          kind: "install",
          wanted: { kind: "git", address: ADDRESS, folder: "." },
        },
        signal,
      ),
    );
    await plugins.press(sheet.press, signal);
    const lock = JSON.parse(
      new TextDecoder().decode(await files.read("/mine/plugins.lock")),
    ) as { readonly plugins: readonly { readonly source: unknown }[] };
    expect([
      sheet.kind === "install" ? sheet.from : sheet.kind,
      bench.fetched,
      lock.plugins.map((line) => line.source),
    ]).toEqual([
      `${ADDRESS}, at commit ${COMMIT.slice(0, 10)}`,
      [null, COMMIT],
      [{ kind: "git", address: ADDRESS, revision: COMMIT, folder: "." }],
    ]);
  });

  test("a source whose files changed since they were shown is refused in words, and nothing is written", async () => {
    const files = await planted(MANIFEST, {});
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    await write(
      files,
      `${SOURCE}/toolkits/reviewers/words.ts`,
      "export const words = 'changed'",
    );
    expect(
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
    ).toEqual([
      "The files in the folder garden-tools are not the ones you were shown: look at the plugin again before installing it",
      true,
    ]);
  });

  test("a folder typed with a trailing slash whose files changed since they were shown is refused naming the folder's last part", async () => {
    const files = await planted(MANIFEST, {});
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: `${SOURCE}/` } },
        signal,
      ),
    );
    await write(
      files,
      `${SOURCE}/toolkits/reviewers/words.ts`,
      "export const words = 'changed'",
    );
    expect(
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
    ).toEqual([
      "The files in the folder garden-tools are not the ones you were shown: look at the plugin again before installing it",
      true,
    ]);
  });

  test("a folder source whose plugin.json changed since it was shown, with the same files, is refused in words, and nothing is written", async () => {
    const files = await planted(MANIFEST, {});
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const sheet = sheetOf(
      await plugins.look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    await write(
      files,
      `${SOURCE}/plugin.json`,
      JSON.stringify({ ...MANIFEST, name: "Other reviewers", roles: [] }),
    );
    expect(
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
    ).toEqual([
      "The files in the folder garden-tools are not the ones you were shown: look at the plugin again before installing it",
      true,
    ]);
  });

  test("a plugin that brings an id already in your folder, or one of Tend's own, is refused naming both before anything is written, at the look and at the press", async () => {
    const files = await planted(
      { ...MANIFEST, toolkits: ["reviewers", "lamp"] },
      {},
    );
    const plugins = pluginsOf(
      benchOf(files, MINE, [
        LAMP,
        {
          kind: "role",
          id: "pull-reviewer",
          name: "pull-reviewer",
          yours: false,
        },
      ]).ports,
    );
    const pressed = {
      kind: "install",
      source: { kind: "folder", path: SOURCE },
      sha256: "ab".repeat(32),
    } as const;
    expect([
      await refusedWritingNothing(files, () =>
        plugins.look(
          { kind: "install", wanted: { kind: "folder", path: SOURCE } },
          signal,
        ),
      ),
      await refusedWritingNothing(files, () => plugins.press(pressed, signal)),
    ]).toEqual([
      [
        "Reviewers brings the toolkit lamp, and Lamp, a toolkit in your folder, has that id: Tend places nothing of it, so give one of them an id of its own",
        true,
      ],
      [
        "The files in the folder garden-tools are not the ones you were shown: look at the plugin again before installing it",
        true,
      ],
    ]);
  });

  test("a path that would leave your folder is refused in words before anything is written: a link in the plugin, or a link in your folder where it would land", async () => {
    const linked = await planted(MANIFEST, {});
    await linked.symlink("/etc", `${SOURCE}/toolkits/reviewers/out`);
    const outward = await planted(MANIFEST, {});
    await outward.createDirAll("/elsewhere");
    await outward.symlink("/elsewhere", "/mine/roles");
    const look = (files: Files) => () =>
      pluginsOf(benchOf(files, MINE, []).ports).look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      );
    expect([
      await refusedWritingNothing(linked, look(linked)),
      await refusedWritingNothing(outward, look(outward)),
      await everything(outward, "/elsewhere"),
    ]).toEqual([
      [
        "toolkits/reviewers/out is a link: a plugin's files are real files inside it, so Tend places nothing of it",
        true,
      ],
      [
        "roles in your folder is a link, so roles/pull-reviewer.ts would land outside your folder: Tend writes nothing",
        true,
      ],
      [],
    ]);
  });

  test("a plugins.lock in your folder that is a link is refused in words at the look and at the press, and nothing is written, the lines it reaches kept", async () => {
    const files = await planted(MANIFEST, {});
    await write(
      files,
      "/elsewhere/plugins.lock",
      JSON.stringify({ plugins: [] }),
    );
    await files.symlink("/elsewhere/plugins.lock", "/mine/plugins.lock");
    const plugins = pluginsOf(benchOf(files, MINE, [LAMP]).ports);
    const sheet = sheetOf(
      await pluginsOf(
        benchOf(await planted(MANIFEST, {}), MINE, [LAMP]).ports,
      ).look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      ),
    );
    const words =
      "plugins.lock in your folder is a link, not a file: put it right before installing, updating or removing a plugin";
    expect([
      await refusedWritingNothing(files, () =>
        plugins.look(
          { kind: "install", wanted: { kind: "folder", path: SOURCE } },
          signal,
        ),
      ),
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
      await everything(files, "/elsewhere"),
    ]).toEqual([
      [words, true],
      [words, true],
      [["/elsewhere/plugins.lock", JSON.stringify({ plugins: [] })]],
    ]);
  });

  test("a folder inside a repository reached through a link is refused in words, and nothing is written", async () => {
    const files = await planted(MANIFEST, {});
    await write(files, "/outside/inner/plugin.json", JSON.stringify(MANIFEST));
    await write(
      files,
      "/outside/inner/toolkits/reviewers/index.ts",
      "export default reviewers",
    );
    await files.symlink("/outside", `${SOURCE}/plugins`);
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    expect(
      await refusedWritingNothing(files, () =>
        plugins.look(
          {
            kind: "install",
            wanted: { kind: "git", address: ADDRESS, folder: "plugins/inner" },
          },
          signal,
        ),
      ),
    ).toEqual([
      `plugins in ${ADDRESS} is a link: a plugin is a real folder inside its repository, so Tend places nothing of it`,
      true,
    ]);
  });

  test("a folder inside a repository that climbs out of it, or a folder not given whole, is refused as the ask is read", () => {
    const asked = (wanted: object) =>
      decodeWith(pluginAsking, { kind: "install", wanted });
    expect(
      [
        asked({ kind: "git", address: ADDRESS, folder: "../elsewhere" }),
        asked({ kind: "git", address: ADDRESS, folder: "/etc" }),
        asked({ kind: "folder", path: "garden-tools" }),
      ].map((read) => (read.kind === "refused" ? read.why : "read")),
    ).toEqual([
      "value.wanted.folder: must be a path inside the repository, as plugins/reviewers, or . for its root",
      "value.wanted.folder: must be a path inside the repository, as plugins/reviewers, or . for its root",
      "value.wanted.path: must be the whole path of a folder on this machine, starting with /",
    ]);
  });

  test("a file of yours where the plugin places one, a plugin already installed, a node_modules folder, one written for a newer Tend, and no folder named are each refused in words, writing nothing", async () => {
    const yours = await planted(MANIFEST, {
      "/mine/roles/pull-reviewer.ts": "mine",
    });
    const twice = await planted(MANIFEST, {});
    await pluginsOf(benchOf(twice, MINE, []).ports).press(
      sheetOf(
        await pluginsOf(benchOf(twice, MINE, []).ports).look(
          { kind: "install", wanted: { kind: "folder", path: SOURCE } },
          signal,
        ),
      ).press,
      signal,
    );
    const npm = await planted(MANIFEST, {
      [`${SOURCE}/toolkits/reviewers/node_modules/left-pad/index.js`]: "pad",
    });
    const newer = await planted(
      { ...MANIFEST, writtenFor: SDK_INTERFACE + 1 },
      {},
    );
    const unnamed = await planted(MANIFEST, {});
    const look = (files: Files, place: YourPlace) => () =>
      pluginsOf(benchOf(files, place, []).ports).look(
        { kind: "install", wanted: { kind: "folder", path: SOURCE } },
        signal,
      );
    expect([
      await refusedWritingNothing(yours, look(yours, MINE)),
      await refusedWritingNothing(twice, look(twice, MINE)),
      await refusedWritingNothing(npm, look(npm, MINE)),
      await refusedWritingNothing(newer, look(newer, MINE)),
      await refusedWritingNothing(
        unnamed,
        look(unnamed, {
          kind: "refused",
          why: "no folder of yours is named on this machine",
        }),
      ),
    ]).toEqual([
      [
        "roles/pull-reviewer.ts is in your folder already, and the plugin places a file there: Tend writes over nothing of yours, so move yours first",
        true,
      ],
      [
        "Reviewers is in your folder already: update it, or remove it before installing it again",
        true,
      ],
      [
        "toolkits/reviewers/node_modules is a node_modules folder: what a plugin needs from npm does not reach your other machine, so Tend places nothing of it",
        true,
      ],
      [
        `Reviewers is written for version ${SDK_INTERFACE + 1} of Tend's toolkit interface, and this Tend has version ${SDK_INTERFACE}: update Tend to load it, or use a copy written for version ${SDK_INTERFACE}`,
        true,
      ],
      ["no folder of yours is named on this machine", true],
    ]);
  });

  test("a git address that cannot be fetched is refused in its words, and a fetch that answers another commit than the one pressed places nothing", async () => {
    const files = await planted(MANIFEST, {});
    const plugins = pluginsOf(benchOf(files, MINE, []).ports);
    const strayed: Fetch = async () => ({
      kind: "fetched",
      folder: SOURCE,
      revision: LATER,
      done: async () => {},
    });
    const pressed = sheetOf(
      await plugins.look(
        {
          kind: "install",
          wanted: { kind: "git", address: ADDRESS, folder: "." },
        },
        signal,
      ),
    ).press;
    const elsewhere = pluginsOf({
      ...benchOf(files, MINE, []).ports,
      fetch: strayed,
    });
    expect([
      await refusedWritingNothing(files, () =>
        plugins.look(
          {
            kind: "install",
            wanted: {
              kind: "git",
              address: "https://example.com/nobody.git",
              folder: ".",
            },
          },
          signal,
        ),
      ),
      await refusedWritingNothing(files, () =>
        elsewhere.press(pressed, signal),
      ),
    ]).toEqual([
      ["https://example.com/nobody.git could not be fetched", true],
      [
        `${ADDRESS} answered commit ${LATER} where ${COMMIT} was asked for, so Tend places nothing of it`,
        true,
      ],
    ]);
  });
});
