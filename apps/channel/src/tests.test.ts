import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
import {
  landedFor,
  landedPath,
  receiptPath,
  selectedGroups,
  TEST_GROUPS,
  touchedBy,
  type Receipt,
} from "./tests";

const REPO = "/checkout";

const names = (
  groups: readonly { readonly name: string }[],
): readonly string[] => groups.map((group) => group.name);

describe("which tests a publish runs (from tooling/test-shards.ts, carried)", () => {
  test("a change runs the groups whose roots hold it", () => {
    expect(names(touchedBy(["apps/app/src/main.tsx"]))).toEqual([
      "types",
      "checks",
      "app",
    ]);
    expect(names(touchedBy(["apps/daemon/src/main.ts"]))).toEqual([
      "types",
      "checks",
      "daemon",
      "lane",
    ]);
    expect(names(touchedBy(["bun.lock"]))).toEqual([
      "types",
      "app",
      "daemon",
      "lane",
    ]);
    expect(names(touchedBy(["tooling/check-tree.ts"]))).toEqual([
      "types",
      "checks",
    ]);
    expect(names(touchedBy(["docs/notes.md", "apps-other/x.ts"]))).toEqual([]);
  });

  test("with no receipt, or --full, every group runs; after a tested receipt, only what changed since its commit", async () => {
    const bench = fakeWorld(FAKE_START);
    const asked: string[][] = [];
    const git = async (args: readonly string[]): Promise<string> => {
      asked.push([...args]);
      return args[0] === "diff"
        ? "apps/app/src/main.tsx\n"
        : "packages/view/new.ts\n";
    };
    expect(
      names(await selectedGroups(bench.files, git, REPO, "changed")),
    ).toEqual(["types", "checks", "app", "daemon", "lane"]);
    const receipt: Receipt = {
      digest: "0123456789ab",
      commit: "c0ffee",
      at: "2026-11-19T00:00:00.000Z",
      untested: false,
      groups: ["types"],
    };
    await bench.files.writeAtomic(
      receiptPath(REPO, receipt.digest),
      new TextEncoder().encode(JSON.stringify(receipt)),
    );
    await bench.files.writeAtomic(
      receiptPath(REPO, "ffffffffffff"),
      new TextEncoder().encode(
        JSON.stringify({
          ...receipt,
          digest: "ffffffffffff",
          commit: "later",
          at: "2026-11-20T00:00:00.000Z",
          untested: true,
        }),
      ),
    );
    expect(
      names(await selectedGroups(bench.files, git, REPO, "changed")),
    ).toEqual(["types", "checks", "app", "daemon", "lane"]);
    expect(asked[0]).toEqual(["diff", "--name-only", "--no-renames", "c0ffee"]);
    expect(names(await selectedGroups(bench.files, git, REPO, "full"))).toEqual(
      ["types", "checks", "app", "daemon", "lane"],
    );
    const quiet = async (args: readonly string[]): Promise<string> =>
      args[0] === "diff" ? "apps/app/src/main.tsx\n" : "";
    expect(
      names(await selectedGroups(bench.files, quiet, REPO, "changed")),
    ).toEqual(["types", "checks", "app"]);
  });
});

describe("a build accepts the landing lane's receipt for its commit", () => {
  const MAIN = "/main";
  const LANDED = "c0ffeec0ffeec0ffeec0ffeec0ffeec0ffeec0ff";
  const RELEASE = "feedfacefeedfacefeedfacefeedfacefeedface";
  const PIN = "packages/world/src/install.ts";
  const pinned = (version: string): string =>
    `export type System = "macos" | "other"\n\nexport const VERSION_PIN = "${version}"\n`;
  const passed: Receipt = {
    digest: "0123456789ab",
    commit: LANDED,
    at: "2026-12-09T12:00:00.000Z",
    untested: false,
    groups: TEST_GROUPS.map((group) => group.name),
  };

  type Tree = {
    readonly head: string;
    readonly parent: string;
    readonly changed: readonly string[];
    readonly untracked: readonly string[];
    readonly pinnedThen: string;
  };

  const gitOf =
    (tree: Tree) =>
    async (args: readonly string[]): Promise<string> => {
      if (args[0] === "rev-parse")
        return args[1] === "HEAD" ? tree.head : tree.parent;
      if (args[0] === "diff") return tree.changed.join("\n");
      if (args[0] === "ls-files") return tree.untracked.join("\n");
      if (args[0] === "show" && args[1] === `${LANDED}:${PIN}`)
        return tree.pinnedThen;
      throw new Error(`git ${args.join(" ")} is not scripted`);
    };

  const landedIn = async (
    tree: Tree,
    receipt: Receipt,
    pinnedNow = pinned("0.1.70"),
  ): Promise<Receipt | null> => {
    const bench = fakeWorld(FAKE_START);
    await bench.files.writeAtomic(
      `${REPO}/${PIN}`,
      new TextEncoder().encode(pinnedNow),
    );
    await bench.files.writeAtomic(
      landedPath(MAIN, receipt.commit),
      new TextEncoder().encode(JSON.stringify(receipt)),
    );
    return landedFor(bench.files, gitOf(tree), REPO, MAIN);
  };

  test("the lane's commit itself, or its release commit that only moves the version pins, takes the receipt", async () => {
    expect(
      await landedIn(
        {
          head: LANDED,
          parent: "0ld",
          changed: [],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
      ),
    ).toEqual(passed);
    expect(
      await landedIn(
        {
          head: RELEASE,
          parent: LANDED,
          changed: [PIN],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
      ),
    ).toEqual(passed);
  });

  test("a receipt for another commit, an untested one, or one missing a group is not taken", async () => {
    expect(
      await landedIn(
        {
          head: RELEASE,
          parent: "0ld",
          changed: [],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
      ),
    ).toBeNull();
    expect(
      await landedIn(
        {
          head: LANDED,
          parent: "0ld",
          changed: [],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        { ...passed, untested: true },
      ),
    ).toBeNull();
    expect(
      await landedIn(
        {
          head: LANDED,
          parent: "0ld",
          changed: [],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        { ...passed, groups: ["types", "checks", "app", "daemon"] },
      ),
    ).toBeNull();
  });

  test("a changed or untracked file on top of the lane's commit, even inside a pin's file, falls back to the usual run", async () => {
    expect(
      await landedIn(
        {
          head: LANDED,
          parent: "0ld",
          changed: ["apps/app/src/main.tsx"],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
      ),
    ).toBeNull();
    expect(
      await landedIn(
        {
          head: LANDED,
          parent: "0ld",
          changed: [],
          untracked: ["apps/daemon/src/new.ts"],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
      ),
    ).toBeNull();
    expect(
      await landedIn(
        {
          head: RELEASE,
          parent: LANDED,
          changed: [PIN],
          untracked: [],
          pinnedThen: pinned("0.1.69"),
        },
        passed,
        `${pinned("0.1.70")}export const ALSO = 1\n`,
      ),
    ).toBeNull();
  });
});
