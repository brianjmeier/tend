import { describe, expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import {
  fakeRepo,
  foldered,
  type FakeRepo,
} from "../../../../packages/repo/src/fake";
import {
  parseRemote,
  type Remote,
  type Worktree,
} from "../../../../packages/repo/src/index";
import { memFiles, type MemFiles } from "../../../../packages/world/src/fake";
import { parseBranch, type Branch } from "../../../../packages/world/src/index";
import { worktrees, type Worktrees } from "./index";
import {
  clearWhenLow,
  foldersRefusal,
  rebuildableOf,
  type Owned,
} from "./rebuildable";

const ROOT = "/work/tendies";
const GB = 1e9;
const remote = parseRemote("ssh://git.example/hours.git") as Remote;
const branch = (text: string): Branch => parseBranch(text) as Branch;
const ash = TendyId.spelled("t-ash");
const birch = TendyId.spelled("t-birch");
const oak = TendyId.spelled("t-oak");
const bytes = new TextEncoder().encode("built");

const named = (...folders: readonly string[]): Json =>
  folders.map((folder) => ({ folder }));

type Bench = {
  readonly fake: FakeRepo;
  readonly files: MemFiles;
  readonly kept: Worktrees;
  readonly told: { readonly head: TendyId; readonly words: string }[];
  readonly reports: string[];
};

const bench = (): Bench => {
  const fake = fakeRepo();
  fake.serve(remote);
  const files = memFiles();
  const made = worktrees(foldered(fake, files), files, ROOT, {
    bytes: 1_000_000,
    entries: 1_000_000,
  });
  if ("kind" in made) throw new Error(made.why);
  return { fake, files, kept: made, told: [], reports: [] };
};

const checkedOut = async (
  { kept, files, fake }: Bench,
  owner: TendyId,
): Promise<Worktree> => {
  const answer = await kept.checkout(
    owner,
    { remote, branch: branch(`${owner}-work`), from: "kept-or-default" },
    null,
  );
  if (answer.kind !== "checked-out")
    throw new Error(`answered ${JSON.stringify(answer)}`);
  const at = answer.worktree.at;
  files.place(`${at}/.next/server/app.js`, bytes);
  files.place(`${at}/dist/keep.txt`, bytes);
  files.place(`${at}/.env`, bytes);
  fake.ignore(at, ".next", "folder");
  fake.ignore(at, "dist", "tracked");
  fake.ignore(at, ".env", "file");
  return answer.worktree;
};

const freeing = (files: MemFiles, low: number, after: number): MemFiles => {
  files.spare(low);
  return {
    ...files,
    remove: async (path) => {
      await files.remove(path);
      files.spare(after);
    },
  };
};

const rebuildable = rebuildableOf(named(".next", "dist"), 20);

const resting = (owner: TendyId): Owned => ({
  name: owner === ash ? "Ash" : "Birch",
  head: oak,
  working: owner === birch,
  rebuildable,
});

const clearing = (
  { fake, kept, told, reports }: Bench,
  files: MemFiles,
  owned: (owner: TendyId) => Owned | null,
) =>
  clearWhenLow(
    {
      kept,
      repo: fake,
      files,
      owned,
      inform: async (head, words) => {
        told.push({ head, words });
      },
      report: (what, error) => reports.push(`${what}: ${String(error)}`),
    },
    null,
  );

const there = async (files: MemFiles, path: string): Promise<boolean> =>
  (await files.kind(path)).kind !== "missing";

describe("clearing rebuildable folders when the disk runs low", () => {
  test("a resting Tendy's worktree loses only the named folder git ignores, and the garden's head is told what was freed", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 4 * GB, 7.5 * GB);

    await clearing(made, files, resting);

    expect(await there(files, `${tree.at}/.next`)).toBe(false);
    expect(await there(files, `${tree.at}/dist/keep.txt`)).toBe(true);
    expect(await there(files, `${tree.at}/.env`)).toBe(true);
    expect(await there(files, `${tree.at}/.git/tend-aside`)).toBe(false);
    expect(made.told.map((one) => one.head)).toEqual([oak]);
    expect(made.told[0]!.words).toContain("3.5 GB");
    expect(made.told[0]!.words).toContain(`Ash's worktree at ${tree.at}`);
    expect(made.told[0]!.words).toContain(".next");
    expect(made.reports).toEqual([]);
  });

  test("a worktree whose Tendy is working is left whole", async () => {
    const made = bench();
    const tree = await checkedOut(made, birch);
    const files = freeing(made.files, 4 * GB, 7.5 * GB);

    await clearing(made, files, resting);

    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("a Tendy that starts working once its folders are listed keeps them whole", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 4 * GB, 7.5 * GB);
    let asked = 0;

    await clearing(made, files, (owner) => {
      asked += 1;
      return { ...resting(owner), working: asked > 1 };
    });

    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("a folder is moved out of the worktree before it is deleted, so a delete that fails leaves nothing half there", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    made.files.spare(4 * GB);
    const files: MemFiles = {
      ...made.files,
      remove: async (path) => {
        if (
          path.endsWith("tend-aside") &&
          (await made.files.kind(path)).kind === "folder" &&
          (await made.files.list(path)).length > 0
        )
          throw new Error("the disk failed");
        await made.files.remove(path);
      },
    };

    await clearing(made, files, resting);

    expect(await there(files, `${tree.at}/.next`)).toBe(false);
    expect(made.reports.map((one) => one.includes("the disk failed"))).toEqual([
      true,
    ]);
  });

  test("a listed folder that has become a link is left where it is, and what it points to is never touched", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    await made.files.remove(`${tree.at}/.next`);
    made.files.place("/outside/keys/id", bytes);
    made.files.link("/outside/keys", `${tree.at}/.next`);
    const files = freeing(made.files, 4 * GB, 7.5 * GB);

    await clearing(made, files, resting);

    expect(await there(files, "/outside/keys/id")).toBe(true);
    expect((await files.kind(`${tree.at}/.next`)).kind).toBe("symlink");
    expect(made.told).toEqual([]);
  });

  test("a listed folder reached through a link out of the worktree is left whole", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    made.files.place("/outside/web/.next/id", bytes);
    made.files.link("/outside/web", `${tree.at}/apps`);
    made.fake.ignore(tree.at, "apps/.next", "folder");
    const files = freeing(made.files, 4 * GB, 7.5 * GB);

    await clearing(made, files, (owner) => ({
      ...resting(owner),
      rebuildable: rebuildableOf(named("apps/.next"), 20),
    }));

    expect(await there(files, "/outside/web/.next/id")).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("nothing is cleared while the disk has as much free as the garden asks", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 20 * GB, 30 * GB);

    await clearing(made, files, resting);

    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("nothing is cleared when the garden names no folders or no size", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 1 * GB, 30 * GB);

    for (const off of [rebuildableOf([], 20), rebuildableOf(named(".next"), 0)])
      await clearing(made, files, (owner) => ({
        ...resting(owner),
        rebuildable: off,
      }));

    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("a worktree whose Tendy the roster does not hold live is left whole", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 1 * GB, 30 * GB);

    await clearing(made, files, () => null);

    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
    expect(made.told).toEqual([]);
  });

  test("a name matches the folder at any depth, a path with a slash only from the worktree's root, and an ignored folder inside a named one goes with it", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    made.fake.ignore(tree.at, "apps/web/.turbo", "folder");
    made.fake.ignore(tree.at, "apps/web/build/cache", "folder");
    made.fake.ignore(tree.at, "packages/build", "folder");
    made.files.place(`${tree.at}/apps/web/.turbo/log`, bytes);
    made.files.place(`${tree.at}/apps/web/build/cache/one`, bytes);
    made.files.place(`${tree.at}/apps/web/build/index.ts`, bytes);
    made.files.place(`${tree.at}/packages/build/out`, bytes);
    const files = freeing(made.files, 1 * GB, 2 * GB);

    await clearing(made, files, (owner) => ({
      ...resting(owner),
      rebuildable: rebuildableOf(named(".turbo", "apps/*/build"), 20),
    }));

    expect(await there(files, `${tree.at}/apps/web/.turbo`)).toBe(false);
    expect(await there(files, `${tree.at}/apps/web/build/cache`)).toBe(false);
    expect(await there(files, `${tree.at}/apps/web/build/index.ts`)).toBe(true);
    expect(await there(files, `${tree.at}/packages/build/out`)).toBe(true);
    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
  });
});

describe("the folders a garden names", () => {
  test("are folder names or paths inside the worktree whose last part names the folder", () => {
    expect(foldersRefusal(named(".next", "apps/*/.next", ".turbo"))).toBeNull();
    expect(foldersRefusal([])).toBeNull();
    for (const wrong of [
      "/tmp",
      "../out",
      "apps/../..",
      ".",
      "",
      "*",
      "**",
      "***",
      "*/**",
      "apps/**/.next",
      "apps/*",
      "*.pem",
      ".next*",
    ])
      expect(foldersRefusal(named(wrong))).not.toBeNull();
    expect(foldersRefusal(".next")).not.toBeNull();
    expect(foldersRefusal([".next"])).not.toBeNull();
  });
});
