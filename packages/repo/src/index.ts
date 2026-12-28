import type {
  Branch,
  CommitId,
  NameRefusal,
  Push,
  ReadingAt,
  ReadingFrom,
  RefName,
  BranchAt,
} from "../../world/src/index";

declare const remoteBrand: unique symbol;

export type Remote = string & { readonly [remoteBrand]: "Remote" };

const MISREAD = /[\s\p{Cc}]/u;

export const parseRemote = (text: string): Remote | NameRefusal =>
  text !== "" && !text.startsWith("-") && !MISREAD.test(text)
    ? (text as Remote)
    : { kind: "refused", name: "remote", text };

export type RepoDir = {
  readonly path: string;
};

export const strandedWords = (branch: Branch, count: number): string =>
  count === 1
    ? `${branch} has 1 commit that is on no remote branch, so the worktree stays on ${branch}, and so does the commit`
    : `${branch} has ${count} commits that are on no remote branch, so the worktree stays on ${branch}, and so do they`;

export const strandedOntoWords = (
  branch: Branch,
  onto: Branch,
  count: number,
): string =>
  count === 1
    ? `${branch} has 1 commit that is on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so does the commit: branch.stand a branch name no one has, and the commit comes along`
    : `${branch} has ${count} commits that are on no remote branch and ${onto} already exists, so the worktree stays on ${branch}, and so do they: branch.stand a branch name no one has, and they come along`;

export type Leaving = "landed" | "open";

export type Absent = "refuse" | "make";

export type Underway = "rebase" | "merge" | "cherry-pick";

export const detachedWords = (branch: Branch): string =>
  `the worktree's HEAD is on no branch, so the worktree stays as it is: put any commits made there on a branch, then switch back to ${branch}`;

export const underwayWords = (underway: Underway, branch: Branch): string =>
  `a ${underway} is under way in the worktree on ${branch}, so it stays there: finish it with git ${underway} --continue, or drop it with git ${underway} --abort, first`;

export const conflictedWords = (
  branch: Branch,
  base: Branch,
  files: readonly string[],
): string =>
  `rebasing ${branch} onto ${base} conflicts in ${files.join(", ")}, so the rebase was undone and ${branch} is as it was`;

export const defaultWords = (branch: Branch, remote: Remote): string =>
  `${branch} is the default branch of ${remote}, and a worktree is never moved onto it`;

export const unlandedWords = (words: string): string =>
  `${words}; nothing landed`;

export const switchedWords = (branch: Branch, on: string): string =>
  `the worktree's HEAD is on ${on}, not on ${branch}, the branch it holds, so nothing lands: switch back to ${branch} first, or keep ${on} by naming it to branch.stand`;

export const checkoutWords = (remote: Remote): string =>
  `this garden's repository, ${remote}, is a folder with a checkout of its own: its default branch is whatever is checked out there, so nothing lands on it; push your branch with branch.push`;

export const noDefaultWords = (remote: Remote, so: string): string =>
  `${remote} names no default branch, ${so}`;

const bytesWords = (bytes: number): string =>
  bytes >= 1_000_000 ? `${Math.round(bytes / 1_000_000)} MB` : `${bytes} bytes`;

export const oversizedWords = (
  files: readonly string[],
  most: number,
): string =>
  files.length === 1
    ? `${files[0]} is a file no commit holds, over ${bytesWords(most)}: Tend keeps no file that large, so the worktree stays until it is moved out, deleted or ignored by git`
    : `${files.join(", ")} are files no commit holds, each over ${bytesWords(most)}: Tend keeps no file that large, so the worktree stays until they are moved out, deleted or ignored by git`;

export const nextSave = (
  changes: RefName,
  taken: readonly string[],
  used: number,
): number => {
  const numbers = taken
    .filter((ref) => ref.startsWith(`${changes}/`))
    .map((ref) => Number(ref.slice(changes.length + 1)))
    .filter((number) => Number.isSafeInteger(number) && number > 0);
  return Math.max(used, ...numbers) + 1;
};

export type Nested = {
  readonly path: string;
  readonly place: "worktree" | "modules";
};

export type Limits = { readonly bytes: number; readonly entries: number };

export type Holding =
  "refuse" | { readonly delete: readonly Nested[]; readonly whole: boolean };

const heldKey = (nested: readonly Nested[], whole: boolean): string =>
  JSON.stringify([
    nested.map((one) => `${one.place} ${one.path}`).sort(),
    whole,
  ]);

export const sameHeld = (
  one: { readonly nested: readonly Nested[]; readonly whole: boolean },
  other: { readonly nested: readonly Nested[]; readonly whole: boolean },
): boolean =>
  heldKey(one.nested, one.whole) === heldKey(other.nested, other.whole);

export const keptBy = (
  holding: Holding,
  held: { readonly nested: readonly Nested[]; readonly whole: boolean },
): boolean =>
  holding === "refuse"
    ? held.nested.length > 0 || !held.whole
    : !sameHeld(held, { nested: holding.delete, whole: holding.whole });

const listed = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const namesOf = (nested: readonly Nested[]): string =>
  listed(
    nested.map((one) =>
      one.place === "worktree"
        ? one.path
        : `modules/${one.path} in its git folder`,
    ),
  );

const PART =
  "Tend could not finish looking through it for repositories of its own";

export const nestedWords = (
  nested: readonly Nested[],
  whole: boolean,
): string => {
  const held =
    nested.length === 0
      ? PART
      : `it holds ${nested.length === 1 ? "a repository" : "repositories"} of its own at ${namesOf(nested)}${whole ? "" : `, and ${PART}`}`;
  return `${held}, and Tend gives up by itself only a worktree that provably holds none, so it stays until the person gives it up, which deletes ${nested.length === 0 ? "whatever it holds" : nested.length === 1 ? "that repository" : "those repositories"} with it`;
};

export const strangeWords = (nested: readonly string[]): string =>
  `it holds ${nested.length === 1 ? "a repository" : "repositories"} at ${listed(nested)} that Tend did not see when it gave the worktree up, so Tend leaves it there: move out what you need and delete the folder`;

export const NOT_LEFT =
  "it is not the folder of a removed worktree that Tend left there, so Tend deletes nothing there and forgets it";

export type Stuck = { readonly at: string; readonly why: string };

export const unwantedWords =
  "it was wanted again by the time Tend was about to remove it, so nothing was removed";

export const deletedWords = (nested: readonly Nested[]): string =>
  nested.length === 0
    ? ""
    : `the ${nested.length === 1 ? "repository" : "repositories"} at ${namesOf(nested)} ${nested.length === 1 ? "is" : "are"} deleted with it`;

export const savedElsewhereWords = (changes: RefName): string =>
  `${changes} no longer holds the save this drop named, so nothing was dropped`;

export const keptNowhereWords = (changes: RefName): string =>
  `${changes} is not in this machine's clone, so there are no changes there to lay back`;

export const movedOnWords = (branch: Branch, changes: RefName): string =>
  `${branch} moved on since its changes were kept at ${changes}, so they stay there`;

export const commitsGoneWords = (branch: Branch, commits: RefName): string =>
  `${commits} is gone, so Tend could not check that ${branch} holds every commit that was kept there`;

export const commitsApartWords = (branch: Branch, commits: RefName): string =>
  `${branch} has commits of its own that are on no remote branch and not at ${commits}, so those stay there`;

export const absentWords = (branch: Branch, remote: Remote): string =>
  `${remote} has no branch ${branch}`;

export const unheldWords = (
  commit: CommitId,
  remote: Remote,
  from: ReadingFrom,
): string =>
  from.kind === "remote"
    ? `${commit} is not a commit ${remote} has at ${from.refs.join(" or ")}`
    : `${commit} is not a commit this machine's clone of ${remote} holds`;

export type Clone = {
  readonly remote: Remote;
  readonly dir: RepoDir;
};

type Attachment =
  | { readonly kind: "attached"; readonly branch: Branch }
  | { readonly kind: "elsewhere"; readonly why: string };
export const attachmentOf = (
  assigned: Branch,
  on: string | null,
): Attachment =>
  on === assigned
    ? { kind: "attached", branch: assigned }
    : {
        kind: "elsewhere",
        why:
          on === null ? detachedWords(assigned) : switchedWords(assigned, on),
      };

export type Worktree = {
  readonly at: string;
  readonly branch: Branch;
};

export type Checkout = {
  readonly remote: Remote;
  readonly branch: Branch;
  readonly changed: boolean;
  readonly unpushed: number;
  readonly ahead: number;
};

export type SignedOut = "missing" | "unconfirmed";

export type Oversized = {
  readonly file: string;
  readonly bytes: number;
  readonly stamp: string | null;
};

export type Saved = {
  readonly ref: RefName;
  readonly commit: CommitId;
  readonly files: number;
  readonly bytes: number;
  readonly when: number;
};

export type RepoFault =
  | { readonly kind: "unreachable"; readonly why: string }
  | { readonly kind: "missing"; readonly path: string }
  | { readonly kind: "taken"; readonly branch: Branch; readonly at: string }
  | { readonly kind: "rejected"; readonly to: RefName; readonly why: string }
  | { readonly kind: "dirty"; readonly path: string }
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "signed-out";
      readonly remote: Remote;
      readonly cli: string;
      readonly state: SignedOut;
      readonly where: string;
    }
  | { readonly kind: "no-branch"; readonly branch: Branch }
  | {
      readonly kind: "oversized";
      readonly files: readonly Oversized[];
      readonly most: number;
    }
  | {
      readonly kind: "nested";
      readonly nested: readonly Nested[];
      readonly whole: boolean;
    };

export type BranchFrom = "kept" | "kept-or-default";

export type Landing =
  | {
      readonly kind: "landed";
      readonly branch: Branch;
      readonly commit: CommitId;
    }
  | {
      readonly kind: "already";
      readonly branch: Branch;
      readonly commit: CommitId;
    }
  | { readonly kind: "moved"; readonly branch: Branch };

export type Read =
  | { readonly kind: "placed"; readonly commit: CommitId }
  | { readonly kind: "refreshed"; readonly commit: CommitId }
  | { readonly kind: "emptied"; readonly fault: RepoFault };

export type Ensured = {
  readonly kind: "ensured";
  readonly dir: RepoDir;
  readonly fetched: boolean;
};

export type Repo = {
  holdsCopy(remote: Remote): Promise<boolean>;
  ensure(
    remote: Remote,
    need: "latest" | readonly CommitId[],
    signal: AbortSignal | null,
  ): Promise<Ensured | RepoFault>;
  fetchHeld(
    remote: Remote,
    signal: AbortSignal,
    started: () => void,
  ): Promise<
    { readonly kind: "fetched" } | { readonly kind: "uncloned" } | RepoFault
  >;
  clones(): Promise<
    { readonly kind: "clones"; readonly clones: readonly Clone[] } | RepoFault
  >;
  addWorktree(
    dir: RepoDir,
    branch: Branch,
    at: string,
    from: BranchFrom,
  ): Promise<{ readonly kind: "added" } | RepoFault>;
  worktrees(
    dir: RepoDir,
  ): Promise<
    | { readonly kind: "worktrees"; readonly worktrees: readonly Worktree[] }
    | RepoFault
  >;
  // Verify the assigned branch is actually checked out without reading the remote.
  attached(at: string): Promise<Attachment | RepoFault>;
  checkout(
    at: string,
  ): Promise<
    { readonly kind: "checkout"; readonly checkout: Checkout } | RepoFault
  >;
  repositoriesIn(
    at: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<
    | {
        readonly kind: "repositories";
        readonly nested: readonly Nested[];
        readonly whole: boolean;
      }
    | RepoFault
  >;
  removeWorktree(
    at: string,
    changes: RefName,
    limits: Limits,
    holding: Holding,
    signal: AbortSignal | null,
    wanted: (changes: RefName | null) => boolean | Promise<boolean>,
  ): Promise<
    { readonly kind: "removed"; readonly changes: RefName | null } | RepoFault
  >;
  /** Deletes the folders of removed worktrees that a stop or a fault left, as the clones' own records name them. */
  clearGoing(
    root: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "cleared"; readonly stuck: readonly Stuck[] } | RepoFault
  >;
  layBack(
    at: string,
    changes: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault>;
  keepCommit(
    at: string,
    to: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "kept" } | RepoFault>;
  dropCommit(
    at: string,
    from: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "dropped" } | RepoFault>;
  layBackCommits(
    at: string,
    commits: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault>;
  saved(
    dir: RepoDir,
  ): Promise<
    { readonly kind: "saved"; readonly saved: readonly Saved[] } | RepoFault
  >;
  dropChanges(
    dir: RepoDir,
    changes: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "dropped" } | RepoFault>;
  unpushed(
    at: string,
    signal: AbortSignal | null,
  ): Promise<
    | { readonly kind: "unpushed"; readonly commits: readonly CommitId[] }
    | RepoFault
  >;
  remoteTip(
    at: string,
    ref: RefName,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "tip"; readonly commit: CommitId | null } | RepoFault
  >;
  push(
    at: string,
    push: Push,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "pushed" } | RepoFault>;
  landHead(
    at: string,
    signal: AbortSignal | null,
  ): Promise<Landing | RepoFault>;
  squash(
    at: string,
    base: Branch,
    message: string,
    asked: BranchAt,
  ): Promise<
    { readonly kind: "squashed"; readonly commit: CommitId } | RepoFault
  >;
  rebase(
    at: string,
    base: Branch,
    asked: BranchAt,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "rebased"; readonly commit: CommitId } | RepoFault
  >;
  move(
    at: string,
    to: Branch,
    absent: Absent,
    leaving: Leaving,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "moved"; readonly from: Branch } | RepoFault>;
  read(
    dir: RepoDir,
    at: string,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Read | RepoFault>;
  readings(
    dir: RepoDir,
  ): Promise<
    | { readonly kind: "readings"; readonly readings: readonly string[] }
    | RepoFault
  >;
  // Answers without waiting for other git work; false too when a record cannot say.
  readsNothing(at: string): Promise<boolean>;
  unread(
    at: string,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "unread" } | RepoFault>;
  ignored(
    at: string,
    named: (path: string) => boolean,
    signal: AbortSignal | null,
  ): Promise<
    | {
        readonly kind: "ignored";
        readonly folders: readonly string[];
        readonly aside: string;
      }
    | RepoFault
  >;
  // What git --version said, once Git older than 2.41 first ran isolated
  // through a clone's info/attributes; null when the signal ends first.
  olderGit(signal: AbortSignal): Promise<string | null>;
};

const signedOutReason = (
  fault: Extract<RepoFault, { readonly kind: "signed-out" }>,
): string =>
  fault.state === "missing"
    ? `${fault.cli} is not on the PATH Tend runs git with on ${fault.where}. Install ${fault.cli} there, run this, then try again:`
    : `${fault.cli} could not confirm that it is signed in to GitHub on ${fault.where} (it is not signed in there, or GitHub cannot be reached from there). To sign in, run this on ${fault.where}, then try again:`;

export const signedOutWords = (
  fault: Extract<RepoFault, { readonly kind: "signed-out" }>,
): string =>
  `${fault.remote} could not be reached: Tend signs in to GitHub through GitHub's CLI, ${fault.cli}, and ${signedOutReason(fault)}\n${fault.cli} auth login`;
