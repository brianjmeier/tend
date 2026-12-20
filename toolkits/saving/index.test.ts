import { describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { defineRole, done, refused, type RoleId, type YourFolder } from "tend";
import { FAKE_SDK, garden } from "tend/testing";

import { FAKE_PROGRAM } from "../../packages/world/src/fake";
import { realWorld } from "../../packages/world/src/real";
import saving, {
  HANDED,
  lookedIn,
  namings,
  NO_FOLDER,
  READING,
  testLine,
  thisGarden,
  typeCheckLine,
} from "./index";

const saver = defineRole({
  id: "saver",
  tools: ["saving.where"],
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

const FOLDER = "/Users/someone/My Tend";

const asked = async (yours: YourFolder) => {
  const g = garden({ toolkits: [saving], roles: [saver] });
  g.folder(yours);
  return g.wear("saver").call("saving.where", {});
};

const EXAMPLES = {
  folder: `${FAKE_SDK}/tests/own`,
  readme: `${FAKE_SDK}/tests/own/README.md`,
  typeCheck: `BUN_BE_BUN=1 '${FAKE_PROGRAM}' '${FAKE_SDK}/node_modules/typescript/lib/tsc.js' -p '${FAKE_SDK}/tests/own'`,
  test: `(cd -- '${FAKE_SDK}/tests/own' && BUN_BE_BUN=1 '${FAKE_PROGRAM}' test)`,
};

describe("saving.where answers where what is saved goes on this machine, and the lines that check it", () => {
  test("a loaded folder is answered with Settings' notes, what it holds, the two lines with this machine's program and SDK, and the examples the app carries", async () => {
    const answer = await asked({
      kind: "current",
      plugins: [],
      from: "here",
      refused: [],
      folder: FOLDER,
      notes: ["your tsconfig.json does not extend ./.tend/sdk/tsconfig.json"],
      roles: ["lighter" as RoleId],
      toolkits: ["Lamp"],
    });
    expect(answer).toEqual(
      done("here", {
        folder: FOLDER,
        state: {
          kind: "loaded",
          notes: [
            "your tsconfig.json does not extend ./.tend/sdk/tsconfig.json",
          ],
          refused: [],
          toolkits: ["Lamp"],
          roles: ["lighter"],
          plugins: [],
        },
        namesThisGarden: [],
        unread: [],
        typeCheck: `BUN_BE_BUN=1 '${FAKE_PROGRAM}' '${FAKE_SDK}/node_modules/typescript/lib/tsc.js' -p '${FOLDER}'`,
        test: `(cd -- '${FOLDER}' && BUN_BE_BUN=1 '${FAKE_PROGRAM}' test)`,
        examples: EXAMPLES,
      }),
    );
  });

  test("a loaded folder that refused some of what it holds names each refused toolkit or role with its reason, in the words Settings shows", async () => {
    const refusedOne = {
      name: "toolkits/kettle.ts",
      why: "has the id shelf, as a toolkit of Tend's own does: give it an id of its own",
    };
    const answer = await asked({
      kind: "current",
      plugins: [],
      from: "here",
      refused: [refusedOne],
      folder: FOLDER,
      notes: [],
      roles: [],
      toolkits: ["Lamp"],
    });
    expect(answer).toMatchObject(
      done("here", {
        folder: FOLDER,
        state: {
          kind: "loaded",
          notes: [],
          refused: [refusedOne],
          toolkits: ["Lamp"],
          roles: [],
        },
      }),
    );
  });

  test("each plugin in the folder is answered with where it came from and whether its files are as placed, in the words Settings shows, loaded or refused", async () => {
    const plugins = [
      {
        name: "Lamps",
        version: "1.0.0",
        from: "the folder /Users/someone/lamps",
        state: "changed" as const,
      },
    ];
    const loaded = await asked({
      kind: "current",
      plugins,
      from: "here",
      refused: [],
      folder: FOLDER,
      notes: [],
      roles: [],
      toolkits: ["Lamp"],
    });
    const refusedWhole = await asked({
      kind: "refused",
      plugins,
      from: "here",
      folder: FOLDER,
      why: "toolkits/lamp.ts: no tool",
      roles: [],
      toolkits: [],
      shipped: { roles: [], toolkits: [] },
    });
    expect([loaded, refusedWhole]).toMatchObject([
      done("here", { state: { kind: "loaded", plugins } }),
      done("here", { state: { kind: "refused", plugins } }),
    ]);
  });

  test("a folder the daemon refused is answered with why, and the lines still check it", async () => {
    const answer = await asked({
      kind: "refused",
      plugins: [],
      from: "here",
      folder: FOLDER,
      why: "toolkits/lamp.ts: no tool",
      roles: [],
      toolkits: [],
      shipped: { roles: [], toolkits: [] },
    });
    expect(answer).toMatchObject(
      done("here", {
        folder: FOLDER,
        state: { kind: "refused", why: "toolkits/lamp.ts: no tool" },
        typeCheck: typeCheckLine(FAKE_PROGRAM, FAKE_SDK, FOLDER),
      }),
    );
  });

  test("a folder still being read says to ask again", async () => {
    expect(
      await asked({ kind: "loading", from: "here", folder: FOLDER }),
    ).toMatchObject(
      done("here", { state: { kind: "reading", words: READING } }),
    );
  });

  test("no folder named here, and a folder handed from the machine the person sits at, are refused in words that say what to tell the person", async () => {
    expect([
      await asked({ kind: "unnamed", from: "here" }),
      await asked({
        kind: "current",
        plugins: [],
        from: "handed",
        refused: [],
        folder: "/home/you/.local/lib/dev.tend/b1/own/Hx7Qa2Lm9P",
        notes: [],
        roles: [],
        toolkits: [],
      }),
    ]).toEqual([refused("invalid", NO_FOLDER), refused("denied", HANDED)]);
  });

  test("a file under the folder's toolkits or roles that still names a Tendy of this garden, its folder, the SDK or the home folder is answered with the words it names; prose that only holds a name inside a word is not", async () => {
    const g = garden({ toolkits: [saving], roles: [saver] });
    g.folder({
      kind: "current",
      plugins: [],
      from: "here",
      refused: [],
      folder: FOLDER,
      notes: [],
      roles: [],
      toolkits: [],
    });
    const tend = g.wear("saver");
    const name = g.roster
      .roster()
      .entries.find((entry) => entry.parent !== null)!.name;
    const write = (path: string, text: string) =>
      g.world.files.writeAtomic(
        `${FOLDER}/${path}`,
        new TextEncoder().encode(text),
      );
    await write("toolkits/lamp/index.ts", `export const who = "${name}"\n`);
    await write(
      "toolkits/lamp/index.test.ts",
      `const sdk = "${FAKE_SDK}/packages"\nconst word = "un${name}ed"\n`,
    );
    await write("roles/lighter.ts", "export const plain = 1\n");
    await write("toolkits/.cache/old.ts", `"${name}"`);
    await write("tsconfig.json", `"${name}"`);
    const answer = await tend.call("saving.where", {});
    expect(
      answer.kind === "done"
        ? (answer.done.here as { namesThisGarden: unknown }).namesThisGarden
        : answer,
    ).toEqual([
      { file: "toolkits/lamp/index.test.ts", words: [FAKE_SDK] },
      { file: "toolkits/lamp/index.ts", words: [name] },
    ]);
  });

  test("a name is found as a whole word, and a home folder is found anywhere in a file", () => {
    const here = { names: ["Fern"], paths: ["/Users/someone"] };
    expect(
      namings(here, [
        { file: "a.ts", text: "Fern-like ferns, Fernando" },
        { file: "b.ts", text: "said Fern." },
        { file: "c.ts", text: "cd /Users/someone/x" },
      ]),
    ).toEqual([
      { file: "b.ts", words: ["Fern"] },
      { file: "c.ts", words: ["/Users/someone"] },
    ]);
  });

  test("a Tendy that ended under the saver is a name of this garden too, and a path of one character is not one", () => {
    const here = thisGarden({ entries: [] }, ["Fern"], "/sdk", "/mine", "/");
    expect([
      here,
      namings(here, [
        {
          file: "a.ts",
          text: 'import { done } from "tend"\nconst who = "Fern"',
        },
      ]),
    ]).toEqual([
      { names: ["Fern"], paths: ["/mine", "/sdk"] },
      [{ file: "a.ts", words: ["Fern"] }],
    ]);
  });

  test("a file that cannot be read is answered by name beside the ones that were, and the rest is still looked in", async () => {
    const root = await mkdtemp(`${tmpdir()}/tend-saving-`);
    await mkdir(`${root}/toolkits/lamp`, { recursive: true });
    await writeFile(
      `${root}/toolkits/lamp/index.ts`,
      "export const lit = true\n",
    );
    await writeFile(
      `${root}/toolkits/lamp/locked.ts`,
      "export const locked = true\n",
    );
    await chmod(`${root}/toolkits/lamp/locked.ts`, 0o000);
    try {
      expect(await lookedIn(realWorld().files, root)).toEqual({
        saved: [
          { file: "toolkits/lamp/index.ts", text: "export const lit = true\n" },
        ],
        unread: ["toolkits/lamp/locked.ts"],
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a line run as given reaches a folder whose name holds a space and a quote, or starts with a dash, and leaves the shell where it was", async () => {
    const root = await mkdtemp(`${tmpdir()}/tend-saving-`);
    const folder = `${root}/it's my folder`;
    await mkdir(folder);
    await mkdir(`${root}/-x`);
    await writeFile(`${folder}/test`, "");
    await writeFile(`${root}/-x/test`, "");
    try {
      const ls = Bun.which("ls") ?? "/bin/ls";
      const ran = async (line: string): Promise<readonly [string, number]> => {
        const child = Bun.spawn(["/bin/sh", "-c", `${line}; pwd`], {
          cwd: root,
          env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
          stdout: "pipe",
          stderr: "pipe",
        });
        return Promise.all([new Response(child.stdout).text(), child.exited]);
      };
      const there = await realpath(root);
      expect([
        await ran(testLine(ls, folder)),
        await ran(testLine(ls, "-x")),
      ]).toEqual([
        [`test\n${there}\n`, 0],
        [`test\n${there}\n`, 0],
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
