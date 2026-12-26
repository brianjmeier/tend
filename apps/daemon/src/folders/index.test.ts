import { describe, expect, test } from "bun:test";

import {
  SettingId,
  type Control,
  type Json,
  type ListedSetting,
  type TendyId,
  tendJobListed,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  FileError,
  type Files,
  type MachineId,
} from "../../../../packages/world/src/index";
import {
  folderLooked,
  foldersUnder,
  knownFoldersOf,
  type FolderReading,
} from "./index";

const HOME = "/Users/you";

const bench = async () => {
  const fake = fakeWorld(FAKE_START);
  const files = fake.files;
  for (const folder of [
    `${HOME}/code/tend`,
    `${HOME}/code/shelf`,
    `${HOME}/.config`,
    `${HOME}/Music`,
    "/Volumes/work",
  ])
    await files.createDirAll(folder);
  await files.writeAtomic(
    `${HOME}/notes.txt`,
    new TextEncoder().encode("the shelf's secret plans"),
  );
  await files.writeAtomic(
    `${HOME}/code/README.md`,
    new TextEncoder().encode("read me"),
  );
  await files.symlink("/Volumes/work", `${HOME}/work`);
  await files.symlink(`${HOME}/notes.txt`, `${HOME}/notes-link`);
  return files;
};

const reading = (
  files: FolderReading["files"],
  home: string | null,
  known: readonly string[],
): FolderReading => ({ files, home, known: () => known });

describe("the folders directly under a path, read by the daemon of the machine asked", () => {
  test("answers the names of the folders under the path asked, a folder a link leads to among them, and never a file's name or contents", async () => {
    const files = await bench();
    const read = await foldersUnder(reading(files, HOME, []), HOME);
    expect(read).toEqual({
      kind: "listed",
      listing: {
        at: HOME,
        folders: [".config", "Music", "code", "work"],
        known: [],
      },
    });
    expect(
      JSON.stringify(read).includes("notes") ||
        JSON.stringify(read).includes("plans"),
    ).toBe(false);
  });

  test("asked at no path, answers the machine's home; a path asked is read from the root with its dots taken out", async () => {
    const files = await bench();
    expect([
      await foldersUnder(reading(files, HOME, []), null),
      await foldersUnder(reading(files, HOME, []), `${HOME}/code/tend/../`),
    ]).toEqual([
      {
        kind: "listed",
        listing: {
          at: HOME,
          folders: [".config", "Music", "code", "work"],
          known: [],
        },
      },
      {
        kind: "listed",
        listing: { at: `${HOME}/code`, folders: ["shelf", "tend"], known: [] },
      },
    ]);
  });

  test("an empty folder answers no names, and the folders Tend knows on the machine come with every answer", async () => {
    const files = await bench();
    expect(
      await foldersUnder(
        reading(files, HOME, [`${HOME}/code/tend`]),
        `${HOME}/Music`,
      ),
    ).toEqual({
      kind: "listed",
      listing: {
        at: `${HOME}/Music`,
        folders: [],
        known: [`${HOME}/code/tend`],
      },
    });
  });

  test("a folder looked at says whether it is a git repository, a worktree's .git file and a bare repository counting as one, so a new Tendy can be offered a worktree of it", async () => {
    const files = await bench();
    await files.createDirAll(`${HOME}/code/tend/.git`);
    await files.writeAtomic(
      `${HOME}/code/shelf/.git`,
      new TextEncoder().encode(
        "gitdir: /Users/you/code/tend/.git/worktrees/shelf",
      ),
    );
    await files.createDirAll(`${HOME}/code/shed.git/objects`);
    await files.writeAtomic(
      `${HOME}/code/shed.git/HEAD`,
      new TextEncoder().encode("ref: refs/heads/main"),
    );
    expect(
      await Promise.all(
        [
          `${HOME}/code/tend/`,
          `${HOME}/code/shelf`,
          `${HOME}/code/shed.git`,
          `${HOME}/code`,
          `${HOME}/work`,
        ].map((at) => folderLooked(files, at)),
      ),
    ).toEqual([
      {
        kind: "looked",
        folder: { at: `${HOME}/code/tend`, kind: "repository" },
      },
      {
        kind: "looked",
        folder: { at: `${HOME}/code/shelf`, kind: "repository" },
      },
      {
        kind: "looked",
        folder: { at: `${HOME}/code/shed.git`, kind: "repository" },
      },
      { kind: "looked", folder: { at: `${HOME}/code`, kind: "plain" } },
      { kind: "looked", folder: { at: `${HOME}/work`, kind: "plain" } },
    ]);
  });

  test("a folder looked at that is not from the root, not there or a file is refused in words", async () => {
    const files = await bench();
    expect(
      await Promise.all(
        ["code", `${HOME}/gone`, `${HOME}/notes.txt`].map((at) =>
          folderLooked(files, at),
        ),
      ),
    ).toEqual([
      {
        kind: "refused",
        why: "a folder is read from the root, like /Users/you, and code does not start at /",
      },
      { kind: "refused", why: `${HOME}/gone is not there` },
      { kind: "refused", why: `${HOME}/notes.txt is a file, not a folder` },
    ]);
  });

  test("a path not from the root, a folder that is not there, a file and a daemon started with no home are refused in words", async () => {
    const files = await bench();
    expect(
      await Promise.all([
        foldersUnder(reading(files, HOME, []), "code"),
        foldersUnder(reading(files, HOME, []), `${HOME}/gone`),
        foldersUnder(reading(files, HOME, []), `${HOME}/notes.txt`),
        foldersUnder(reading(files, null, []), null),
      ]),
    ).toEqual([
      {
        kind: "refused",
        why: "a folder is read from the root, like /Users/you, and code does not start at /",
      },
      { kind: "refused", why: `${HOME}/gone is not there` },
      { kind: "refused", why: `${HOME}/notes.txt is a file, not a folder` },
      {
        kind: "refused",
        why: "this machine's daemon was started with no HOME, so a folder is named from the root, like /Users/you",
      },
    ]);
  });

  test("a folder the daemon cannot read is refused in the daemon's words", async () => {
    const files = await bench();
    const shut: FolderReading["files"] = {
      kind: (path) => files.kind(path),
      canonicalize: (path) => files.canonicalize(path),
      list: async (path) => {
        throw new FileError("other", path, "EACCES: permission denied");
      },
    } satisfies Pick<Files, "list" | "kind" | "canonicalize">;
    expect(await foldersUnder(reading(shut, HOME, []), HOME)).toEqual({
      kind: "refused",
      why: `the folders in ${HOME} could not be read (${HOME}: EACCES: permission denied)`,
    });
  });
});

describe("the folders Tend knows on a machine", () => {
  const listed = (
    id: string,
    control: Control,
    value: Json,
  ): ListedSetting => ({
    setting: { id: SettingId.spelled(id), path: [], label: id, control, value },
    heading: "Tend",
    job: tendJobListed("gardens"),
    chosen: true,
    from: { kind: "machine" },
    above: { kind: "default" },
    critical: null,
    passes: null,
    aboveValue: "",
    default: "",
    items: null,
  });
  const mac = "mac" as MachineId;
  const devbox = "devbox" as MachineId;
  const worktrees = "/daemon/worktrees";

  test("are the folders its settings name and the worktrees its Tendies work in, each once, never a repository's address or a setting of another kind", () => {
    const here = [
      listed("code.own", { kind: "folder" }, `${HOME}/tend-code`),
      listed("databases.folder", { kind: "folder" }, ""),
      listed("pr.botNudge", { kind: "text", trims: false }, "/not/a/folder"),
    ];
    const gardens: Readonly<Record<string, readonly ListedSetting[]>> = {
      "t-shelf": [
        listed("repository", { kind: "repository" }, `${HOME}/code/tend`),
      ],
      "t-quiet-heron": [
        listed(
          "repository",
          { kind: "repository" },
          "git@github.com:you/shelf.git",
        ),
      ],
    };
    const entries = [
      { id: "t-shelf" as TendyId, machine: mac, worktree: null },
      {
        id: "t-quiet-heron" as TendyId,
        machine: mac,
        worktree: `${HOME}/code/tend`,
      },
      {
        id: "t-calm-otter" as TendyId,
        machine: mac,
        worktree: "/worktrees/t-calm-otter",
      },
    ];
    expect(
      knownFoldersOf({
        machine: mac,
        worktrees,
        entries,
        here,
        listed: (garden) => gardens[garden] ?? [],
      }),
    ).toEqual([
      `${HOME}/code/tend`,
      `${HOME}/tend-code`,
      "/worktrees/t-calm-otter",
    ]);
  });

  test("leave out the worktrees and the gardens' folders of Tendies another machine keeps", () => {
    const entries = [
      { id: "t-shelf" as TendyId, machine: mac, worktree: `${HOME}/wt/shelf` },
      { id: "t-far-garden" as TendyId, machine: devbox, worktree: null },
      {
        id: "t-far-heron" as TendyId,
        machine: devbox,
        worktree: "/home/you/wt/heron",
      },
    ];
    const gardens: Readonly<Record<string, readonly ListedSetting[]>> = {
      "t-shelf": [
        listed("repository", { kind: "repository" }, `${HOME}/code/shelf`),
      ],
      "t-far-garden": [
        listed("repository", { kind: "repository" }, "/home/you/code/far"),
      ],
      "t-far-heron": [],
    };
    expect(
      knownFoldersOf({
        machine: mac,
        worktrees,
        entries,
        here: [],
        listed: (garden) => gardens[garden] ?? [],
      }),
    ).toEqual([`${HOME}/code/shelf`, `${HOME}/wt/shelf`]);
  });

  test("never offer folders under the daemon's own worktrees folder", () => {
    const entries = [
      {
        id: "t-shelf" as TendyId,
        machine: mac,
        worktree: `${worktrees}/t-shelf`,
      },
      { id: "t-heron" as TendyId, machine: mac, worktree: `${HOME}/code/tend` },
    ];
    const gardens: Readonly<Record<string, readonly ListedSetting[]>> = {
      "t-shelf": [
        listed("repository", { kind: "repository" }, `${HOME}/code/shelf`),
      ],
      "t-heron": [
        listed("repository", { kind: "repository" }, `${worktrees}/t-other`),
      ],
    };
    expect(
      knownFoldersOf({
        machine: mac,
        worktrees,
        entries,
        here: [],
        listed: (garden) => gardens[garden] ?? [],
      }),
    ).toEqual([`${HOME}/code/shelf`, `${HOME}/code/tend`]);
  });
});
