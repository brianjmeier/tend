import { message, type MessageOf } from "./message";
import {
  at,
  list,
  nullable,
  struct,
  text,
  whole,
  words,
  type At,
} from "./decode";
import { idKind, TendyId, type Id } from "./ids";

export type BuildId = Id<"BuildId">;

export const BUILD_GRAMMAR = "1 to 64 letters, digits, '.', '-', '_' or '+'";

export const BuildId = idKind<BuildId>("build's name", BUILD_GRAMMAR, (text) =>
  /^[A-Za-z0-9._+-]{1,64}$/.test(text),
);

export const buildOf = (version: string, digest: string): BuildId =>
  BuildId.spelled(`${version}+${digest}`);

export const versionOfBuild = (build: string): string => build.split("+")[0]!;

type Version = {
  readonly core: readonly bigint[];
  readonly pre: readonly (bigint | string)[];
  readonly commits: bigint | null;
};

const NUMBER = "0|[1-9]\\d*";
const IDENTIFIER = `(?:${NUMBER}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const VERSION = new RegExp(
  `^(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})(?:-(${IDENTIFIER}(?:\\.${IDENTIFIER})*))?(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?$`,
);

const CUT_FROM_MAIN = /^([1-9]\d{0,17})\.[0-9a-f]{8}\.[0-9a-f]{12}$/;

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
  const commits = CUT_FROM_MAIN.exec(found[5] ?? "")?.[1];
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

export type ReportedGroup = {
  readonly kind: string;
  readonly reason: string;
  readonly subject: string;
  readonly words: string;
  readonly count: number;
  readonly firstSeen: At;
  readonly lastSeen: At;
  readonly giveUp: { readonly owner: TendyId } | null;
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
      giveUp: nullable(struct<{ readonly owner: TendyId }>({ owner: TendyId })),
    }),
  ),
});

export type ReportAsked = { readonly machine: string };

export const reportAsked = struct<ReportAsked>({ machine: text });

export type WorktreeGiveUp = MessageOf<typeof worktreeGiveUp>;
export const worktreeGiveUp = message({
  machine: text,
  owner: TendyId,
});

export const GIVE_UP_SAYS =
  "Gives up a worktree no Tendy owns, named by the machine it is on and the owner its trouble's giveUp names: removes it. Refused when it holds commits no remote branch has, changes not committed, or a Tendy the roster knows. Called by a Tendy, it removes nothing: it goes up as a card on your board, and only the person's press removes it.";
