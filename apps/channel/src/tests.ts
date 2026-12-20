import type { Files } from "../../../packages/world/src/index";
import { SOURCE_FOLDERS } from "../../pack/src/index";
import { PINS, pinnedIn, repinned } from "./pins";

export type TestMode = "changed" | "full" | "untested";

export type TestGroup = {
  readonly name: string;
  readonly roots: readonly string[];
  readonly args: readonly string[];
};

export type Receipt = {
  readonly digest: string;
  readonly commit: string;
  readonly at: string;
  readonly untested: boolean;
  readonly groups: readonly string[];
};

export const RECEIPTS = ".cache/tend/receipts";

export const LANDED = ".cache/tend/landed";

type Git = (args: readonly string[]) => Promise<string>;

const DAEMON_TESTS = [
  "packages",
  "apps/daemon",
  "apps/helper",
  "tests",
  "roles",
  "toolkits",
  "apps/pack",
  "apps/install",
  "apps/desktop",
  "apps/channel",
] as const;

const APP_TESTS = ["apps/app", "packages/view", "packages/client"] as const;

const SOURCE = SOURCE_FOLDERS.map((folder) => `${folder}/`);

const folders = (paths: readonly string[]): readonly string[] =>
  paths.map((path) => `./${path}`);

const TESTS = "tooling/test-parallel.ts";

const TEST_FLAGS = [
  "--no-isolate",
  "--timings=.cache/tend/test-timings.json",
  "--update-timings",
] as const;

export const TEST_GROUPS: readonly TestGroup[] = [
  {
    name: "types",
    roots: [...SOURCE, "tooling/", "tsconfig.json", "package.json", "bun.lock"],
    args: ["run", "check-types"],
  },
  {
    name: "checks",
    roots: [...SOURCE, "tooling/", "tsconfig.json", "package.json"],
    args: ["run", "check-deps"],
  },
  {
    name: "app",
    roots: [...APP_TESTS, TESTS, "package.json", "bun.lock"],
    args: [TESTS, "suite", ...TEST_FLAGS, ...folders(APP_TESTS)],
  },
  {
    name: "daemon",
    roots: [...DAEMON_TESTS, TESTS, "package.json", "bun.lock"],
    args: [
      TESTS,
      "suite",
      ...TEST_FLAGS,
      "--path-ignore-patterns=**/*.lane.test.ts",
      ...folders(DAEMON_TESTS),
    ],
  },
  {
    name: "lane",
    roots: [...DAEMON_TESTS, TESTS, "package.json", "bun.lock"],
    args: ["run", "test:lane"],
  },
];

export const receiptPath = (repo: string, digest: string): string =>
  `${repo}/${RECEIPTS}/${digest}.json`;

export const landedPath = (main: string, commit: string): string =>
  `${main}/${LANDED}/${commit}.json`;

const under = (path: string, root: string): boolean =>
  root.endsWith("/")
    ? path.startsWith(root)
    : path === root || path.startsWith(`${root}/`);

export const touchedBy = (changed: readonly string[]): readonly TestGroup[] =>
  TEST_GROUPS.filter((group) =>
    changed.some((path) => group.roots.some((root) => under(path, root))),
  );

export const receiptOf = (bytes: Uint8Array): Receipt | null => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as Receipt;
  } catch {
    return null;
  }
};

const lastReceipt = async (
  files: Files,
  repo: string,
): Promise<Receipt | null> => {
  const folder = `${repo}/${RECEIPTS}`;
  if ((await files.kind(folder)).kind !== "folder") return null;
  const receipts: Receipt[] = [];
  for (const path of (await files.list(folder)).filter((one) =>
    one.endsWith(".json"),
  )) {
    const receipt = receiptOf(await files.read(path));
    if (receipt !== null && !receipt.untested && receipt.groups.length > 0)
      receipts.push(receipt);
  }
  return (
    receipts.sort((one, other) => one.at.localeCompare(other.at)).at(-1) ?? null
  );
};

const answered = (git: Git, args: readonly string[]): Promise<string | null> =>
  git(args).then(
    (text) => text,
    () => null,
  );

const changedSince = async (
  git: Git,
  commit: string,
): Promise<readonly string[] | null> => {
  const changed = await answered(git, [
    "diff",
    "--name-only",
    "--no-renames",
    commit,
  ]);
  if (changed === null) return null;
  const untracked = await git(["ls-files", "--others", "--exclude-standard"]);
  return [...changed.split("\n"), ...untracked.split("\n")]
    .map((line) => line.trim())
    .filter((line) => line !== "");
};

export const selectedGroups = async (
  files: Files,
  git: Git,
  repo: string,
  mode: "changed" | "full",
): Promise<readonly TestGroup[]> => {
  if (mode === "full") return TEST_GROUPS;
  const receipt = await lastReceipt(files, repo);
  if (receipt === null) return TEST_GROUPS;
  const changed = await changedSince(git, receipt.commit);
  return changed === null ? TEST_GROUPS : touchedBy(changed);
};

const onlyRepinned = async (
  files: Files,
  git: Git,
  repo: string,
  commit: string,
  paths: readonly string[],
): Promise<boolean> => {
  for (const path of paths) {
    const pin = PINS.find((one) => one.path === path);
    if (pin === undefined) return false;
    const now = await files.read(`${repo}/${path}`).then(
      (bytes) => new TextDecoder().decode(bytes),
      () => "",
    );
    const version = pinnedIn(pin, now);
    const then = await answered(git, ["show", `${commit}:${path}`]);
    if (
      version === null ||
      then === null ||
      repinned(pin, then, version)?.trim() !== now.trim()
    )
      return false;
  }
  return true;
};

export const landedFor = async (
  files: Files,
  git: Git,
  repo: string,
  main: string,
): Promise<Receipt | null> => {
  for (const ref of ["HEAD", "HEAD~1"]) {
    const commit = (await answered(git, ["rev-parse", ref]))?.trim() ?? "";
    const receipt =
      commit === ""
        ? null
        : await files
            .read(landedPath(main, commit))
            .then(receiptOf, () => null);
    if (
      receipt === null ||
      receipt.commit !== commit ||
      receipt.untested ||
      !TEST_GROUPS.every((group) => receipt.groups.includes(group.name))
    )
      continue;
    const changed = await changedSince(git, commit);
    if (
      changed !== null &&
      (await onlyRepinned(files, git, repo, commit, changed))
    )
      return receipt;
  }
  return null;
};
