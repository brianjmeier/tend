import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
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
  const made = worktrees(foldered(fake, files), files, ROOT);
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
  fake.ignore(at, ".next");
  fake.ignore(at, ".env");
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

const rebuildable = rebuildableOf(".next, dist", 20);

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
      tell: async (head, words) => {
        told.push({ head, words });
      },
      report: (what, error) => reports.push(`${what}: ${String(error)}`),
    },
    null,
  );

const there = async (files: MemFiles, path: string): Promise<boolean> =>
  (await files.kind(path)).kind !== "missing";

describe("clearing rebuildable folders when the disk runs low", () => {
  test("a resting Tendy's worktree loses only the named folder git ignores, and the garden's head is mailed what was freed", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    const files = freeing(made.files, 4 * GB, 7.5 * GB);

    await clearing(made, files, resting);

    expect(await there(files, `${tree.at}/.next`)).toBe(false);
    expect(await there(files, `${tree.at}/dist/keep.txt`)).toBe(true);
    expect(await there(files, `${tree.at}/.env`)).toBe(true);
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

    for (const off of [rebuildableOf("", 20), rebuildableOf(".next", 0)]) {
      await clearing(made, files, (owner) => ({
        ...resting(owner),
        rebuildable: off,
      }));
    }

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

  test("a name matches the folder at any depth, a path with a slash only from the worktree's root, and what is inside a named folder goes with it", async () => {
    const made = bench();
    const tree = await checkedOut(made, ash);
    made.fake.ignore(tree.at, "apps/web/.turbo");
    made.fake.ignore(tree.at, "apps/web/build/cache");
    made.fake.ignore(tree.at, "packages/build");
    made.files.place(`${tree.at}/apps/web/.turbo/log`, bytes);
    made.files.place(`${tree.at}/apps/web/build/cache/one`, bytes);
    made.files.place(`${tree.at}/apps/web/build/index.ts`, bytes);
    made.files.place(`${tree.at}/packages/build/out`, bytes);
    const files = freeing(made.files, 1 * GB, 2 * GB);

    await clearing(made, files, (owner) => ({
      ...resting(owner),
      rebuildable: rebuildableOf(".turbo, apps/*/build", 20),
    }));

    expect(await there(files, `${tree.at}/apps/web/.turbo`)).toBe(false);
    expect(await there(files, `${tree.at}/apps/web/build/cache`)).toBe(false);
    expect(await there(files, `${tree.at}/apps/web/build/index.ts`)).toBe(true);
    expect(await there(files, `${tree.at}/packages/build/out`)).toBe(true);
    expect(await there(files, `${tree.at}/.next/server/app.js`)).toBe(true);
  });
});

describe("the folders a garden names", () => {
  test("are names or paths inside the worktree, never above it, at its root, or a bare *", () => {
    expect(foldersRefusal(".next, apps/*/.next, .turbo")).toBeNull();
    expect(foldersRefusal("")).toBeNull();
    for (const wrong of ["/tmp", "../out", "apps/../..", ".", "*", "apps/*"])
      expect(foldersRefusal(wrong)).not.toBeNull();
    expect(foldersRefusal(3)).not.toBeNull();
  });
});
