import { relative } from "node:path";

import {
  command,
  outputWords,
  succeeded,
  thrownWords,
  type Output,
  type World,
} from "../../../../packages/world/src/index";
import { clipped } from "../prepare/code";
import type { Committed, FolderState } from "./index";

type Pairs = readonly (readonly [string, string])[];

type Place = Pick<World, "processes">;

export const COMMIT_WITHIN_MS = 60_000;

const OWN: Pairs = [
  ["LC_ALL", "C"],
  ["GIT_TERMINAL_PROMPT", "0"],
];

export const MOST_SDK_CHANGE = 40_000;

export const SDK_SOURCE = "packages/tend/src";

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const gitIn =
  (world: Place, reach: () => Pairs) =>
  (
    args: readonly string[],
    cwd: string,
    signal: AbortSignal | null,
  ): Promise<Output> =>
    world.processes.run(
      { ...command("git", args, cwd), env: [...reach(), ...OWN] },
      signal,
    );

const changedIn = (porcelain: string): readonly string[] =>
  porcelain
    .split("\0")
    .filter((entry) => entry.length > 3)
    .map((entry) => entry.slice(3))
    .sort();

export type GitFolder = {
  state(): Promise<FolderState>;
  commit(
    subject: string,
    files: readonly string[],
    signal: AbortSignal | null,
  ): Promise<Committed>;
};

export const gitFolder = (
  world: Pick<World, "processes" | "clock">,
  folder: string,
  reach: () => Pairs,
): GitFolder => {
  const git = gitIn(world, reach);
  const rootOf = async (): Promise<string | { readonly why: string }> => {
    const top = await git(["rev-parse", "--show-toplevel"], folder, null);
    return succeeded(top)
      ? textOf(top.stdout).trim()
      : {
          why: `${folder} is not in a git repository, so an edit there could not be told apart from yours or undone`,
        };
  };
  const committed = async (
    subject: string,
    files: readonly string[],
    signal: AbortSignal,
  ): Promise<Committed> => {
    const added = await git(["add", "--all", "--", ...files], folder, signal);
    if (!succeeded(added))
      return {
        kind: "failed",
        why: `git could not stage the port in ${folder}: ${outputWords(added)}`,
      };
    const made = await git(
      ["commit", "--quiet", "--message", subject, "--", ...files],
      folder,
      signal,
    );
    if (!succeeded(made))
      return {
        kind: "failed",
        why: `git could not commit the port in ${folder}: ${outputWords(made)}`,
      };
    const head = await git(["rev-parse", "HEAD"], folder, signal);
    return succeeded(head)
      ? { kind: "committed", commit: textOf(head.stdout).trim() }
      : {
          kind: "failed",
          why: `git committed the port in ${folder} but could not name the commit: ${outputWords(head)}`,
        };
  };
  return {
    state: async () => {
      const root = await rootOf();
      if (typeof root !== "string")
        return { kind: "not-a-repository", why: root.why };
      const status = await git(
        [
          "status",
          "--porcelain=v1",
          "-z",
          "--untracked-files=all",
          "--no-renames",
          "--",
          ".",
        ],
        folder,
        null,
      );
      if (!succeeded(status))
        return {
          kind: "not-a-repository",
          why: `git could not read the state of ${folder}: ${outputWords(status)}`,
        };
      const tree = await git(
        ["rev-parse", "--verify", "--quiet", "HEAD:./"],
        folder,
        null,
      );
      return {
        kind: "repository",
        tree: succeeded(tree) ? textOf(tree.stdout).trim() : null,
        changed: changedIn(textOf(status.stdout)).map((path) =>
          relative(folder, `${root}/${path}`),
        ),
      };
    },
    commit: async (subject, files, signal) => {
      const spent = new AbortController();
      const timer = world.clock.setTimeout(
        () => spent.abort(),
        COMMIT_WITHIN_MS,
      );
      try {
        return await committed(
          subject,
          files,
          signal === null
            ? spent.signal
            : AbortSignal.any([signal, spent.signal]),
        );
      } catch (error) {
        signal?.throwIfAborted();
        return {
          kind: "failed",
          why: spent.signal.aborted
            ? `git commit did not finish within ${COMMIT_WITHIN_MS / 60_000} minute, perhaps waiting on a commit hook or a signing prompt`
            : `git commit failed: ${thrownWords(error)}`,
        };
      } finally {
        world.clock.clearTimeout(timer);
      }
    },
  };
};

export const sdkChange = async (
  world: Place,
  reach: () => Pairs,
  running: string,
  candidate: string,
): Promise<string> => {
  const diff = await gitIn(world, reach)(
    [
      "diff",
      "--no-index",
      "--no-color",
      "--",
      `${running}/${SDK_SOURCE}`,
      `${candidate}/${SDK_SOURCE}`,
    ],
    candidate,
    null,
  );
  if (
    diff.exit.kind !== "code" ||
    (diff.exit.code !== 0 && diff.exit.code !== 1)
  )
    return `(the change could not be read: ${outputWords(diff)}; compare ${running}/${SDK_SOURCE} with ${candidate}/${SDK_SOURCE} yourself)`;
  const said = textOf(diff.stdout)
    .replaceAll(running, "<running SDK>")
    .replaceAll(candidate, "<new SDK>");
  return said.length === 0
    ? "(no change in the SDK source)"
    : clipped(said, MOST_SDK_CHANGE);
};
