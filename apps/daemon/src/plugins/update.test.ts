import { describe, expect, test } from "bun:test";

import {
  pluginSheet,
  type Answer,
  type PluginSheet,
} from "../../../../packages/protocol/src/index";
import { decoded } from "../../../../packages/protocol/test-support/decoded";
import { systemCryptography } from "../../../../packages/world/src/post-quantum";
import { seqIds } from "../../../../packages/world/src/seq-ids";
import { servedIn } from "./test-support/served";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import { linesKept, pluginsOf, type PluginPorts, type Plugins } from "./index";

const SOURCE = "/Users/someone/garden-tools";

const MANIFEST = {
  name: "Reviewers",
  version: "0.1.0",
  writtenFor: 1,
  toolkits: ["reviewers"],
  roles: ["pull-reviewer"],
};

const CARRIED = ["In the garden Kitchen, Builder carries Reviewers."];

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const signal = new AbortController().signal;

const sheetIn = (answer: Answer): PluginSheet => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return decoded(pluginSheet, answer.done["sheet"]);
};

const whyOf = (answer: { readonly kind: string }): string =>
  "refusal" in answer
    ? (answer as { readonly refusal: { readonly why: string } }).refusal.why
    : JSON.stringify(answer);

const everything = async (
  files: Files,
  at: string,
): Promise<readonly (readonly [string, string])[]> => {
  const found: (readonly [string, string])[] = [];
  const walk = async (path: string): Promise<void> => {
    const kind = (await files.kind(path)).kind;
    if (kind === "file")
      found.push([path, new TextDecoder().decode(await files.read(path))]);
    if (kind === "folder") found.push([path, "folder"]);
    if (kind === "folder")
      for (const child of await files.list(path)) await walk(child);
  };
  await walk(at);
  return found;
};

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

const installed = async () => {
  const { files } = fakeWorld(FAKE_START);
  await write(files, `${SOURCE}/plugin.json`, JSON.stringify(MANIFEST));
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
  await write(files, "/mine/toolkits/lamp.ts", "export default lamp");
  const asked: (readonly string[])[] = [];
  const ports: PluginPorts = {
    hashing: { files, digest: systemCryptography.digest },
    files,
    ids: seqIds(),
    fetch: async () => ({ kind: "refused", why: "no network here" }),
    place: async () => ({ kind: "named", folder: "/mine" }),
    held: () => [],
    carriers: (line) => {
      asked.push(line.toolkits);
      return CARRIED;
    },
    served: servedIn(files),
  };
  const plugins: Plugins = pluginsOf(ports);
  const sheet = sheetIn(
    await plugins.look(
      { kind: "install", wanted: { kind: "folder", path: SOURCE } },
      signal,
    ),
  );
  await plugins.press(sheet.press, signal);
  return { files, plugins, ports, asked };
};

const movedOn = async (files: Files): Promise<void> => {
  await write(
    files,
    `${SOURCE}/plugin.json`,
    JSON.stringify({ ...MANIFEST, version: "0.2.0", roles: [] }),
  );
  await write(
    files,
    `${SOURCE}/toolkits/reviewers/words.ts`,
    "export const words = 2",
  );
  await write(
    files,
    `${SOURCE}/toolkits/reviewers/extra.ts`,
    "export const extra = true",
  );
  await files.remove(`${SOURCE}/roles/pull-reviewer.ts`);
};

const hashing = (files: Files) => ({
  files,
  digest: systemCryptography.digest,
});

describe("updating a plugin when you ask", () => {
  test("an unchanged copy shows what changed at its source and writes nothing; the press places the new files, deletes the ones it no longer has, and its lock line reads as placed", async () => {
    const { files, plugins } = await installed();
    await movedOn(files);
    const before = await everything(files, "/mine");
    const sheet = sheetIn(
      await plugins.look({ kind: "update", name: "Reviewers" }, signal),
    );
    const untouched =
      JSON.stringify(await everything(files, "/mine")) ===
      JSON.stringify(before);
    const updated = await plugins.press(sheet.press, signal);
    expect([
      { ...sheet, press: sheet.press.kind },
      untouched,
      updated.kind,
      (await everything(files, "/mine")).filter(
        ([path]) => !path.endsWith("plugins.lock"),
      ),
      await linesKept(hashing(files))("/mine"),
    ]).toEqual([
      {
        kind: "update",
        name: "Reviewers",
        was: "0.1.0",
        version: "0.2.0",
        from: `the folder ${SOURCE}`,
        changes: [
          { file: "roles/pull-reviewer.ts", change: "removed" },
          { file: "toolkits/reviewers/extra.ts", change: "added" },
          { file: "toolkits/reviewers/words.ts", change: "changed" },
        ],
        press: "update",
      },
      true,
      "done",
      [
        ["/mine", "folder"],
        ["/mine/roles", "folder"],
        ["/mine/toolkits", "folder"],
        ["/mine/toolkits/lamp.ts", "export default lamp"],
        ["/mine/toolkits/reviewers", "folder"],
        ["/mine/toolkits/reviewers/extra.ts", "export const extra = true"],
        ["/mine/toolkits/reviewers/index.ts", "export default reviewers"],
        ["/mine/toolkits/reviewers/words.ts", "export const words = 2"],
      ],
      [
        {
          name: "Reviewers",
          version: "0.2.0",
          from: `the folder ${SOURCE}`,
          state: "as-placed",
        },
      ],
    ]);
  });

  test("a copy changed by hand is said to be, and Update overwrites nothing of it, looked at or pressed", async () => {
    const { files, plugins } = await installed();
    const pressed = sheetIn(
      await plugins.look({ kind: "remove", name: "Reviewers" }, signal),
    ).press;
    await movedOn(files);
    const sheet = sheetIn(
      await plugins.look({ kind: "update", name: "Reviewers" }, signal),
    );
    await write(
      files,
      "/mine/toolkits/reviewers/words.ts",
      "export const words = 'mine'",
    );
    const handWords =
      "you changed Reviewers by hand since it was placed, so Tend keeps your edit and updates nothing of it";
    expect([
      pressed.kind,
      await refusedWritingNothing(files, () =>
        plugins.look({ kind: "update", name: "Reviewers" }, signal),
      ),
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
      (await linesKept(hashing(files))("/mine")).map((line) => line.state),
    ]).toEqual(["remove", [handWords, true], [handWords, true], ["changed"]]);
  });

  test("a source with nothing new, a plugin not in your folder, and a source that changed after it was shown are each refused in words, writing nothing", async () => {
    const { files, plugins } = await installed();
    const same = await refusedWritingNothing(files, () =>
      plugins.look({ kind: "update", name: "Reviewers" }, signal),
    );
    const none = await refusedWritingNothing(files, () =>
      plugins.look({ kind: "update", name: "Lamps" }, signal),
    );
    await movedOn(files);
    const sheet = sheetIn(
      await plugins.look({ kind: "update", name: "Reviewers" }, signal),
    );
    await write(
      files,
      `${SOURCE}/toolkits/reviewers/words.ts`,
      "export const words = 3",
    );
    expect([
      same,
      none,
      await refusedWritingNothing(files, () =>
        plugins.press(sheet.press, signal),
      ),
    ]).toEqual([
      ["Reviewers is as its source has it: there is nothing to update", true],
      ["no plugin named Lamps is in your folder", true],
      [
        "Reviewers in your folder, or its source, changed since you were shown the update: look at it again before updating it",
        true,
      ],
    ]);
  });

  test("into your folder while it is already refused, an update places nothing and says the folder's own words, true for an update as for an install", async () => {
    const { files, ports } = await installed();
    await movedOn(files);
    const broken = pluginsOf({
      ...ports,
      served: async () => ({
        kind: "refused",
        why: "toolkits/lamp.ts does not build",
      }),
    });
    const sheet = sheetIn(
      await broken.look({ kind: "update", name: "Reviewers" }, signal),
    );
    expect(
      await refusedWritingNothing(files, () =>
        broken.press(sheet.press, signal),
      ),
    ).toEqual([
      "your folder does not load as it is: toolkits/lamp.ts does not build. Put that right, then press again: Tend placed nothing of Reviewers",
      true,
    ]);
  });

  test("an update that drops an old file and adds a new one, then fails the check, puts every old file back and takes the added one out", async () => {
    const { files, plugins } = await installed();
    await movedOn(files);
    await write(
      files,
      `${SOURCE}/toolkits/reviewers/extra.ts`,
      "throw does not build: an import is missing",
    );
    const before = await everything(files, "/mine");
    const sheet = sheetIn(
      await plugins.look({ kind: "update", name: "Reviewers" }, signal),
    );
    const pressed = await plugins.press(sheet.press, signal);
    expect([
      pressed.kind,
      JSON.stringify(await everything(files, "/mine")) ===
        JSON.stringify(before),
      (await files.kind("/mine/roles/pull-reviewer.ts")).kind,
      (await files.kind("/mine/toolkits/reviewers/extra.ts")).kind,
    ]).toEqual(["refused", true, "file", "missing"]);
  });
});

describe("removing a plugin", () => {
  test("looking says which gardens' roles carry its toolkits and every file it deletes, and writes nothing; the press deletes its files, the folders they leave empty and its lock line, and nothing of yours", async () => {
    const { files, plugins, asked } = await installed();
    const before = await everything(files, "/mine");
    const sheet = sheetIn(
      await plugins.look({ kind: "remove", name: "Reviewers" }, signal),
    );
    const untouched =
      JSON.stringify(await everything(files, "/mine")) ===
      JSON.stringify(before);
    const removed = await plugins.press(sheet.press, signal);
    expect([
      { ...sheet, press: sheet.press.kind },
      asked,
      untouched,
      removed.kind,
      await everything(files, "/mine"),
      await linesKept(hashing(files))("/mine"),
    ]).toEqual([
      {
        kind: "remove",
        name: "Reviewers",
        version: "0.1.0",
        files: [
          "roles/pull-reviewer.ts",
          "toolkits/reviewers/index.ts",
          "toolkits/reviewers/words.ts",
        ],
        carried: CARRIED,
        changed: false,
        press: "remove",
      },
      [["reviewers"]],
      true,
      "done",
      [
        ["/mine", "folder"],
        ["/mine/plugins.lock", '{\n  "plugins": []\n}\n'],
        ["/mine/roles", "folder"],
        ["/mine/toolkits", "folder"],
        ["/mine/toolkits/lamp.ts", "export default lamp"],
      ],
      [],
    ] as never);
  });

  test("a placed folder later replaced by a link is refused in words by Remove and Update, and nothing is deleted where it leads", async () => {
    const linkedAway = async (pressing: "remove" | "update") => {
      const { files, plugins } = await installed();
      const removing = sheetIn(
        await plugins.look({ kind: "remove", name: "Reviewers" }, signal),
      ).press;
      await movedOn(files);
      const updating = sheetIn(
        await plugins.look({ kind: "update", name: "Reviewers" }, signal),
      ).press;
      await files.createDirAll("/repository");
      await write(
        files,
        "/repository/pull-reviewer.ts",
        "export default pull-reviewer",
      );
      await files.remove("/mine/roles");
      await files.symlink("/repository", "/mine/roles");
      return [
        await refusedWritingNothing(files, () =>
          plugins.press(pressing === "remove" ? removing : updating, signal),
        ),
        await everything(files, "/repository"),
      ];
    };
    const words =
      "roles in your folder is a link, so roles/pull-reviewer.ts is not a file in your folder: Tend deletes nothing";
    const kept = [
      ["/repository", "folder"],
      ["/repository/pull-reviewer.ts", "export default pull-reviewer"],
    ];
    expect([await linkedAway("update"), await linkedAway("remove")]).toEqual([
      [[words, true], kept],
      [[words, true], kept],
    ] as never);
  });

  test("a copy changed by hand says that removing it deletes the changes too", async () => {
    const { files, plugins } = await installed();
    await write(
      files,
      "/mine/toolkits/reviewers/words.ts",
      "export const words = 'mine'",
    );
    const sheet = sheetIn(
      await plugins.look({ kind: "remove", name: "Reviewers" }, signal),
    );
    expect(sheet.kind === "remove" ? sheet.changed : sheet.kind).toBe(true);
  });
});
