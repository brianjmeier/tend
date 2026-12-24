import { message, type MessageOf } from "./message";
import {
  at,
  filledSince,
  flag,
  list,
  nullable,
  struct,
  text,
  whole,
  words,
  type At,
} from "./decode";
import { candidateIdOf, versionOfBuild } from "./candidate";
import { idKind, TendyId, type Id } from "./ids";

export type BuildId = Id<"BuildId">;

export const BUILD_GRAMMAR = "1 to 64 letters, digits, '.', '-', '_' or '+'";

export const BuildId = idKind<BuildId>("build's name", BUILD_GRAMMAR, (text) =>
  /^[A-Za-z0-9._+-]{1,64}$/.test(text),
);

export const buildOf = (version: string, digest: string): BuildId =>
  BuildId.spelled(`${version}+${digest}`);

type Version = {
  readonly core: readonly bigint[];
  readonly pre: readonly (bigint | string)[];
  readonly commits: bigint | null;
};

const NUMBER = "0|[1-9]\\d*";
const IDENTIFIER = `(?:${NUMBER}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const VERSION = new RegExp(
  `^(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`,
);

// Rust's semver crate holds each core number in a u64 and refuses larger ones; both ends must agree on what a version is.
const LARGEST_CORE = 2n ** 64n - 1n;

const versionOf = (text: string): Version | null => {
  const found = VERSION.exec(text);
  if (found === null) return null;
  const core = [BigInt(found[1]!), BigInt(found[2]!), BigInt(found[3]!)];
  if (core.some((part) => part > LARGEST_CORE)) return null;
  const pre =
    found[4] === undefined
      ? []
      : found[4]
          .split(".")
          .map((part) => (/^\d+$/.test(part) ? BigInt(part) : part));
  const commits = candidateIdOf(text)?.commits;
  return { core, pre, commits: commits === undefined ? null : BigInt(commits) };
};

const order = (one: bigint | string, other: bigint | string): number => {
  if (typeof one === "bigint" && typeof other === "bigint")
    return Number(one - other);
  if (typeof one === "bigint") return -1;
  if (typeof other === "bigint") return 1;
  if (one === other) return 0;
  return one < other ? -1 : 1;
};

const comparedCommits = (one: Version, other: Version): number =>
  one.commits === null || other.commits === null
    ? 0
    : Number(one.commits - other.commits);

const compared = (one: Version, other: Version): number => {
  const core = one.core
    .map((part, at) => Number(part - other.core[at]!))
    .find((difference) => difference !== 0);
  if (core !== undefined) return core;
  if (one.pre.length === 0 || other.pre.length === 0)
    return other.pre.length - one.pre.length || comparedCommits(one, other);
  const pre = one.pre
    .map((part, at) =>
      at < other.pre.length ? order(part, other.pre[at]!) : 1,
    )
    .find((difference) => difference !== 0);
  return (
    pre ?? (one.pre.length - other.pre.length || comparedCommits(one, other))
  );
};

export const newerVersion = (candidate: string, than: string): boolean => {
  const one = versionOf(candidate);
  const other = versionOf(than);
  return one !== null && other !== null && compared(one, other) > 0;
};

export const newerBuild = (candidate: BuildId, than: BuildId): boolean =>
  versionOfBuild(candidate) === versionOfBuild(than)
    ? newerVersion(candidate, than)
    : newerVersion(versionOfBuild(candidate), versionOfBuild(than));

export const HEALTH_PATH = "/v1/health";

export type Health = {
  readonly status: "ready";
  readonly instance: string;
  readonly build: BuildId;
  readonly startedAt: At;
  readonly wire: string;
};

export type DaemonHealth = Omit<Health, "wire">;

export const health = struct<Health>({
  status: words(["ready"]),
  instance: text,
  build: BuildId,
  startedAt: at,
  wire: text,
});

export type PhaseLength = { readonly name: string; readonly ms: number };

export type HeldRepository = {
  readonly path: string;
  readonly place: "worktree" | "modules";
};

export type ShownHolds = {
  readonly holds: readonly HeldRepository[];
  readonly whole: boolean;
};

const heldRepository = struct<HeldRepository>({
  path: text,
  place: words(["worktree", "modules"]),
});

const shownHolds = struct<ShownHolds>({
  holds: list(heldRepository),
  whole: flag,
});

export type ReportedGroup = {
  readonly kind: string;
  readonly reason: string;
  readonly subject: string;
  readonly words: string;
  readonly count: number;
  readonly firstSeen: At;
  readonly lastSeen: At;
  readonly giveUp: ({ readonly owner: TendyId } & ShownHolds) | null;
};

export type DaemonReport = MessageOf<typeof daemonReport>;
export const daemonReport = message({
  build: BuildId,
  startedAt: at,
  phases: list(struct<PhaseLength>({ name: text, ms: whole })),
  groups: list(
    struct<ReportedGroup>({
      kind: text,
      reason: text,
      subject: text,
      words: text,
      count: whole,
      firstSeen: at,
      lastSeen: at,
      giveUp: nullable(
        filledSince(
          { holds: [], whole: false },
          struct<{ readonly owner: TendyId } & ShownHolds>({
            owner: TendyId,
            holds: list(heldRepository),
            whole: flag,
          }),
        ),
      ),
    }),
  ),
});

export type ReportAsked = { readonly machine: string };

export const reportAsked = struct<ReportAsked>({ machine: text });

export type WorktreeGiveUp = MessageOf<typeof worktreeGiveUp>;
export const worktreeGiveUp = message({
  machine: text,
  owner: TendyId,
  shown: {
    ...nullable(shownHolds),
    schema: {
      anyOf: [
        { type: "null" },
        {
          type: "object",
          properties: {
            holds: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  path: { type: "string" },
                  place: { enum: ["worktree", "modules"] },
                },
                required: ["path", "place"],
                additionalProperties: false,
              },
            },
            whole: { type: "boolean" },
          },
          required: ["holds", "whole"],
          additionalProperties: false,
        },
      ],
      description:
        "Null when you ask: Tend looks inside the worktree and draws the card. A press the card or a row drew carries what it showed, the repositories the worktree holds and whether Tend finished looking, and is refused if that has changed.",
    },
  },
});

export const GIVE_UP_SAYS =
  "Gives up a worktree whose Tendy is no longer live, named by the machine it is on and the owner its trouble's giveUp names. Tend gives a worktree up by itself only when it provably holds no repository of its own, a clone or a submodule; any other worktree it keeps and reports, and this is how it goes: its commits no remote branch has are kept on a ref in this machine's clone, its changes not committed are saved there too, as worktrees.saved lists them, and the worktree is removed with the repositories it holds, which the card names. Refused when a file no commit holds is too large to save, or when its Tendy is still live. Called by a Tendy, it removes nothing: it goes up as a card on your board, and only the person's press removes it.";

export type WorktreesSavedAsked = MessageOf<typeof worktreesSavedAsked>;
export const worktreesSavedAsked = message({ machine: text });

export const SAVED_SAYS =
  "Lists the changes not committed that Tend saved on a machine when it gave up a worktree: whose they were, the branch and which save of it, numbered from 1 with the newest highest and never used again, the save's commit, the repository, how many files and bytes, and when. A save never replaces another. They stay in that machine's clone of the repository, never pushed, until their Tendy is restored or the person drops them with worktrees.drop.";

export type WorktreeDrop = MessageOf<typeof worktreeDrop>;
export const worktreeDrop = message({
  machine: text,
  tendy: TendyId,
  branch: text,
  commit: text,
  save: {
    ...whole,
    schema: {
      type: "integer",
      minimum: 1,
      description: "Which save of the branch, as worktrees.saved lists it.",
    },
  },
});

export const DROP_SAYS =
  "Drops changes Tend saved on a machine, named by the machine, the Tendy whose they were, the branch, the save and its commit, as worktrees.saved lists them: they are gone for good. Refused when that save no longer holds that commit. Called by a Tendy, it drops nothing: it goes up as a card on your board, and only the person's press drops them.";
