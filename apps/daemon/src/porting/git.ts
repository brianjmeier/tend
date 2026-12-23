import {
  command,
  outputWords,
  succeeded,
  within,
  type Output,
  type World,
} from "../../../../packages/world/src/index";
import { MACHINE_PART, POINTER_TEXT } from "../loader/sdk";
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

// A commit goes on when Tend ends before it. What git and its hooks say goes to a file, because a hook that writes to a pipe nobody reads dies halfway.
const COMMIT = `said=$(mktemp) && exec 3>"$said" 4<"$said" && rm "$said" || exit
git commit "$@" >&3 2>&3 3>&- 4<&-
ended=$?
cat <&4 >&2
exit "$ended"`;

// A file named [id].ts is that file, not a pattern that finds i.ts. This is said for each file, because the person's hooks would inherit a setting for all of git.
const exactly = (files: readonly string[]): readonly string[] =>
  files.map((file) => `:(literal)${file}`);

const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const gitIn =
  (world: Place, reach: () => Pairs) =>
  (args: readonly string[], cwd: string): Promise<Output> =>
    world.processes.run(
      { ...command("git", args, cwd), env: [...reach(), ...OWN] },
      null,
    );

const entriesIn = (porcelain: string): readonly string[] =>
  porcelain.split("\0").filter((entry) => entry.length > 3);

const POINTER = "tsconfig.json";

const abortOf = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    const aborted = (): void => reject(signal.reason);
    if (signal.aborted) aborted();
    else signal.addEventListener("abort", aborted, { once: true });
  });

export type GitFolder = {
  state(): Promise<FolderState>;
  // Nothing stops a commit that has begun, because a hook may have set the person's other edits aside: after a minute, or once the signal aborts, only the wait for it ends.
  commit(
    subject: string,
    files: readonly string[],
    signal: AbortSignal | null,
  ): Promise<Committed>;
};

export const gitFolder = (
  world: Pick<World, "processes" | "clock" | "files">,
  folder: string,
  reach: () => Pairs,
): GitFolder => {
  const git = gitIn(world, reach);
  // Where the folder stands in its repository, in git's own words: the folder's path may reach it through a link.
  const prefixOf = async (): Promise<string | null> => {
    const prefix = await git(["rev-parse", "--show-prefix"], folder);
    return succeeded(prefix) ? textOf(prefix.stdout).replace(/\n$/, "") : null;
  };
  const isPointer = async (): Promise<boolean> => {
    const path = `${folder}/${POINTER}`;
    return (
      (await world.files.kind(path)).kind === "file" &&
      textOf(await world.files.read(path)) === POINTER_TEXT
    );
  };
  // Tend may have stopped waiting for a commit that landed since.
  const landed = async (
    subject: string,
    files: readonly string[],
  ): Promise<string | null> => {
    const left = await git(
      [
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        ...exactly(files),
      ],
      folder,
    );
    if (!succeeded(left) || left.stdout.length > 0) return null;
    const found = await git(
      [
        "rev-list",
        "--max-count=1",
        "--fixed-strings",
        `--grep=${subject}`,
        "HEAD",
        "--",
        ...exactly(files),
      ],
      folder,
    );
    return succeeded(found) ? textOf(found.stdout).trim() || null : null;
  };
  const committed = async (
    subject: string,
    files: readonly string[],
  ): Promise<Committed> => {
    const earlier = await landed(subject, files);
    if (earlier !== null) return { kind: "committed", commit: earlier };
    if (!succeeded(await git(["symbolic-ref", "--quiet", "HEAD"], folder)))
      return {
        kind: "failed",
        why: `${folder} is on no branch, so a commit there could be lost`,
      };
    const added = await git(["add", "--all", "--", ...exactly(files)], folder);
    if (!succeeded(added))
      return {
        kind: "failed",
        why: `git could not stage the port in ${folder}: ${outputWords(added)}`,
      };
    const made = await world.processes.run(
      {
        ...command(
          "/bin/sh",
          [
            "-c",
            COMMIT,
            "sh",
            "--quiet",
            "--message",
            subject,
            "--",
            ...exactly(files),
          ],
          folder,
        ),
        env: [...reach(), ...OWN],
      },
      null,
    );
    if (!succeeded(made))
      return {
        kind: "failed",
        why: `git could not commit the port in ${folder}: ${outputWords(made)}`,
      };
    const head = await git(["rev-parse", "HEAD"], folder);
    return succeeded(head)
      ? { kind: "committed", commit: textOf(head.stdout).trim() }
      : {
          kind: "failed",
          why: `git committed the port in ${folder} but could not name the commit: ${outputWords(head)}`,
        };
  };
  return {
    state: async () => {
      const prefix = await prefixOf();
      if (prefix === null)
        return {
          kind: "not-a-repository",
          why: `${folder} is not in a git repository, so an edit there could not be told apart from yours or undone`,
        };
      const status = await git(
        [
          "status",
          "--porcelain=v1",
          "-z",
          "--untracked-files=all",
          "--no-renames",
          "--",
          ".",
          `:(exclude,literal)${MACHINE_PART}`,
        ],
        folder,
      );
      if (!succeeded(status))
        return {
          kind: "not-a-repository",
          why: `git could not read the state of ${folder}: ${outputWords(status)}`,
        };
      const tree = await git(
        ["rev-parse", "--verify", "--quiet", "HEAD:./"],
        folder,
      );
      if (
        !succeeded(tree) &&
        succeeded(await git(["check-ignore", "--quiet", "."], folder))
      )
        return {
          kind: "not-a-repository",
          why: `the git repository around ${folder} ignores it, so an edit there could not be told apart from yours or undone`,
        };
      const entries = entriesIn(textOf(status.stdout));
      const untracked = `?? ${prefix}${POINTER}`;
      const written = entries.includes(untracked) && (await isPointer());
      return {
        kind: "repository",
        tree: succeeded(tree) ? textOf(tree.stdout).trim() : null,
        changed: entries
          .filter((entry) => !(written && entry === untracked))
          .map((entry) => entry.slice(3 + prefix.length))
          .sort(),
      };
    },
    commit: (subject, files, signal) =>
      within(
        world.clock,
        COMMIT_WITHIN_MS,
        Promise.race([
          committed(subject, files),
          ...(signal === null ? [] : [abortOf(signal)]),
        ]),
        () => ({
          kind: "failed",
          why: `git commit had not finished after ${COMMIT_WITHIN_MS / 60_000} minute, perhaps waiting on a commit hook or a signing prompt, so Tend left it running`,
        }),
      ),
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
