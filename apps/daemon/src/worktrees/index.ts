import type { CheckBranch } from "../../../../packages/tend/src/branch";
import { TendyId } from "../../../../packages/protocol/src/index";
import {
  signedOutWords,
  type BranchFrom,
  type Remote,
  type Repo,
  type RepoFault,
  type Worktree,
} from "../../../../packages/repo/src/index";
import {
  parseRefName,
  sleep,
  thrownWords,
  type Branch,
  type Clock,
  type CommitId,
  type Files,
  type ReadingAt,
  type RefName,
  type Timers,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import type { Report } from "../scope/task";

export type CheckoutSpec = {
  readonly remote: Remote;
  readonly branch: Branch;
  readonly from: BranchFrom;
};

export type Held = {
  readonly owner: TendyId;
  readonly remote: Remote;
  readonly worktree: Worktree;
};

export type CheckedOut =
  | { readonly kind: "checked-out"; readonly worktree: Worktree }
  | { readonly kind: "branch-held"; readonly by: TendyId }
  | RepoFault;

export type Released =
  | { readonly kind: "removed" }
  | { readonly kind: "unpushed"; readonly commits: readonly CommitId[] }
  | RepoFault;

export type GivenUp =
  | { readonly kind: "removed" }
  | { readonly kind: "archived"; readonly ref: RefName }
  | { readonly kind: "kept"; readonly at: string; readonly why: string };

export type GaveUp =
  | { readonly kind: "removed" }
  | { readonly kind: "missing" }
  | { readonly kind: "unread" }
  | { readonly kind: "archived"; readonly ref: RefName }
  | { readonly kind: "dirty"; readonly at: string; readonly why: string }
  | { readonly kind: "unpushed"; readonly at: string; readonly why: string }
  | { readonly kind: "unarchived"; readonly at: string; readonly why: string }
  | { readonly kind: "failed"; readonly at: string; readonly why: string };

export type Swept = {
  readonly at: string;
  readonly owner: TendyId;
  readonly given: GaveUp;
};

export type Fate = "live" | "ended" | "unknown";

export type Stranger = { readonly at: string; readonly owner: TendyId };

export type Sweep = {
  readonly kind: "swept";
  readonly swept: readonly Swept[];
  readonly strangers: readonly Stranger[];
};

export type Reading =
  | {
      readonly kind: "placed";
      readonly at: string;
      readonly remote: Remote;
      readonly commit: CommitId;
    }
  | {
      readonly kind: "refreshed";
      readonly at: string;
      readonly commit: CommitId;
    }
  | { readonly kind: "folder"; readonly at: string; readonly cleared: boolean }
  | { readonly kind: "kept"; readonly at: string; readonly why: string }
  | { readonly kind: "emptied"; readonly at: string; readonly why: string };

export type Worktrees = {
  checkout(
    owner: TendyId,
    spec: CheckoutSpec,
    signal: AbortSignal | null,
  ): Promise<CheckedOut>;
  release(worktree: Worktree, signal: AbortSignal | null): Promise<Released>;
  archive(
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "archived"; readonly ref: RefName } | RepoFault>;
  giveUp(worktree: Worktree, signal: AbortSignal | null): Promise<GaveUp>;
  held(): Promise<
    { readonly kind: "held"; readonly held: readonly Held[] } | RepoFault
  >;
  sweep(
    fate: (owner: TendyId) => Fate,
    signal: AbortSignal | null,
  ): Promise<Sweep | RepoFault>;
  read(
    owner: TendyId,
    remote: Remote | null,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading>;
  unread(owner: TendyId): Promise<GaveUp>;
  readers(): Promise<
    | {
        readonly kind: "readers";
        readonly readers: readonly {
          readonly at: string;
          readonly owner: TendyId;
        }[];
      }
    | RepoFault
  >;
  standing(at: string): Promise<boolean>;
  holds(at: string): boolean;
};

export const SWEEP_EVERY_MS = 60 * 60 * 1000;

export const WORKTREES_FLAG = "--worktrees";

export const givenOf = (gave: GaveUp): GivenUp => {
  if (gave.kind === "archived") return gave;
  if (
    gave.kind === "removed" ||
    gave.kind === "missing" ||
    gave.kind === "unread"
  )
    return { kind: "removed" };
  return { kind: "kept", at: gave.at, why: gave.why };
};

const commitsWords = (commits: readonly CommitId[]): string =>
  commits.length === 1
    ? "1 commit is still not pushed"
    : `${commits.length} commits are still not pushed`;

export const faultWords = (fault: RepoFault): string => {
  if (fault.kind === "missing") return `${fault.path} is missing`;
  if (fault.kind === "taken")
    return `the branch ${fault.branch} is checked out at ${fault.at}`;
  if (fault.kind === "dirty")
    return `${fault.path} has changes that are not committed`;
  if (fault.kind === "rejected")
    return `the remote refused ${fault.to}: ${fault.why}`;
  if (fault.kind === "no-branch")
    return `the branch ${fault.branch} is no longer in this machine's clone, so nothing was checked out`;
  if (fault.kind === "signed-out") return signedOutWords(fault);
  return fault.why;
};

const rootRefusal = (root: string): string | null => {
  const segments = root.split("/").slice(1);
  if (!root.startsWith("/"))
    return `the worktree root ${JSON.stringify(root)} is not an absolute path`;
  if (segments.some((segment) => segment === ""))
    return `the worktree root ${JSON.stringify(root)} has an empty segment`;
  if (segments.some((segment) => segment.startsWith("."))) {
    return `the worktree root ${JSON.stringify(root)} has a dot-folder segment, so ignore rules a repository writes for its own tree (.local/, .cache/) would match its worktrees' paths`;
  }
  return null;
};

const given = (signal: AbortSignal | null): void => {
  if (signal !== null && signal.aborted) throw signal.reason;
};

export const worktrees = (
  repo: Repo,
  files: Files,
  root: string,
  check?: CheckBranch,
): Worktrees | { readonly kind: "refused"; readonly why: string } => {
  const why = rootRefusal(root);
  if (why !== null) return { kind: "refused", why };

  const pathOf = (owner: TendyId): string => `${root}/${owner}`;

  const standing = async (at: string): Promise<boolean> =>
    (await files.kind(at)).kind !== "missing";

  const holds = (at: string): boolean =>
    at === root || at.startsWith(`${root}/`);

  const ownerOf = (at: string): TendyId | null => {
    if (!at.startsWith(`${root}/`)) return null;
    const parsed = TendyId.parse(at.slice(root.length + 1));
    return parsed.kind === "id" ? parsed.id : null;
  };

  const held = async (): Promise<
    { readonly kind: "held"; readonly held: readonly Held[] } | RepoFault
  > => {
    const clones = await repo.clones();
    if (clones.kind !== "clones") return clones;
    const found: Held[] = [];
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir);
      if (listed.kind !== "worktrees") return listed;
      for (const worktree of listed.worktrees) {
        const owner = ownerOf(worktree.at);
        if (owner !== null)
          found.push({ owner, remote: clone.remote, worktree });
      }
    }
    return { kind: "held", held: found };
  };

  const checkout = async (
    owner: TendyId,
    spec: CheckoutSpec,
    signal: AbortSignal | null,
  ): Promise<CheckedOut> => {
    const conflict = await check?.(
      owner,
      spec.remote,
      spec.branch,
      "moves",
      signal,
    );
    if (conflict) return { kind: "refused", why: conflict };
    const ensured = await repo.ensure(spec.remote, signal);
    if (ensured.kind !== "ensured") return ensured;
    given(signal);
    const worktree = { at: pathOf(owner), branch: spec.branch };
    const listed = await repo.worktrees(ensured.dir);
    if (listed.kind !== "worktrees") return listed;
    if (
      listed.worktrees.some(
        (each) => each.at === worktree.at && each.branch === worktree.branch,
      ) &&
      (await standing(worktree.at))
    ) {
      const checked = await repo.attached(worktree.at);
      if (checked.kind === "elsewhere")
        return { kind: "refused", why: checked.why };
      if (checked.kind !== "attached") return checked;
      if (checked.branch !== worktree.branch)
        return {
          kind: "refused",
          why: `The branch at ${worktree.at} changed while restoring it.`,
        };
      return { kind: "checked-out", worktree };
    }
    const added = await repo.addWorktree(
      ensured.dir,
      spec.branch,
      worktree.at,
      spec.from,
    );
    if (added.kind === "added") return { kind: "checked-out", worktree };
    const by = added.kind === "taken" ? ownerOf(added.at) : null;
    return by === null ? added : { kind: "branch-held", by };
  };

  const release = async (
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<Released> => {
    const unpushed = await repo.unpushed(worktree.at, signal);
    if (unpushed.kind === "unpushed" && unpushed.commits.length > 0)
      return unpushed;
    if (unpushed.kind !== "unpushed" && unpushed.kind !== "missing")
      return unpushed;
    const removed = await repo.removeWorktree(worktree.at);
    if (
      unpushed.kind === "missing" &&
      (removed.kind === "removed" || removed.kind === "missing")
    )
      return unpushed;
    return removed.kind === "missing" ? { kind: "removed" } : removed;
  };

  const archive = async (
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "archived"; readonly ref: RefName } | RepoFault
  > => {
    const owner = ownerOf(worktree.at);
    if (owner === null)
      return {
        kind: "refused",
        why: `${worktree.at} is not a worktree under ${root}, so no Tendy owns it`,
      };
    const ref = parseRefName(`refs/tend/archive/${owner}/${worktree.branch}`);
    if (typeof ref !== "string")
      return { kind: "refused", why: `${ref.text} is not a ${ref.name}` };
    const pushed = await repo.push(
      worktree.at,
      { to: ref, lease: null },
      signal,
    );
    return pushed.kind === "pushed" ? { kind: "archived", ref } : pushed;
  };

  const removedOr = (
    worktree: Worktree,
    released: Released,
    done: GaveUp,
    gone: GaveUp,
  ): GaveUp => {
    if (released.kind === "removed") return done;
    if (released.kind === "missing") return gone;
    if (released.kind === "unpushed")
      return {
        kind: "unpushed",
        at: worktree.at,
        why: commitsWords(released.commits),
      };
    if (released.kind === "dirty")
      return { kind: "dirty", at: worktree.at, why: faultWords(released) };
    return { kind: "failed", at: worktree.at, why: faultWords(released) };
  };

  const givingUp = async (
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<GaveUp> => {
    const first = await release(worktree, signal);
    if (first.kind !== "unpushed")
      return removedOr(
        worktree,
        first,
        { kind: "removed" },
        { kind: "missing" },
      );
    const archived = await archive(worktree, signal);
    if (archived.kind !== "archived")
      return {
        kind: "unarchived",
        at: worktree.at,
        why: `its commits could not be archived: ${faultWords(archived)}`,
      };
    return removedOr(
      worktree,
      await release(worktree, signal),
      archived,
      archived,
    );
  };

  const giveUp = (
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<GaveUp> =>
    givingUp(worktree, signal).catch((error: unknown) => ({
      kind: "failed",
      at: worktree.at,
      why: thrownWords(error),
    }));

  const sweep = async (
    fate: (owner: TendyId) => Fate,
    signal: AbortSignal | null,
  ): Promise<Sweep | RepoFault> => {
    const all = await held();
    if (all.kind !== "held") return all;
    const swept: Swept[] = [];
    const strangers: Stranger[] = [];
    for (const each of all.held) {
      const owned = fate(each.owner);
      if (owned === "ended")
        swept.push({
          at: each.worktree.at,
          owner: each.owner,
          given: await giveUp(each.worktree, signal),
        });
      if (owned === "unknown")
        strangers.push({ at: each.worktree.at, owner: each.owner });
    }
    const reading = await readers();
    if (reading.kind !== "readers") return reading;
    for (const each of reading.readers) {
      const owned = fate(each.owner);
      if (owned === "ended")
        swept.push({
          at: each.at,
          owner: each.owner,
          given: await unread(each.owner),
        });
      if (owned === "unknown")
        strangers.push({ at: each.at, owner: each.owner });
    }
    return { kind: "swept", swept, strangers };
  };

  const folder = async (at: string, read: Reading): Promise<Reading> => {
    await files.createDirAll(at);
    return read;
  };

  const cleared = async (
    at: string,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const unread = await repo.unread(at, signal);
    if (unread.kind !== "unread" && unread.kind !== "missing")
      return folder(at, { kind: "kept", at, why: faultWords(unread) });
    return folder(at, {
      kind: "folder",
      at,
      cleared: unread.kind === "unread",
    });
  };

  const reading = async (
    at: string,
    remote: Remote,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const ensured = await repo.ensure(
      remote,
      signal,
      pin.kind === "commit" ? pin.commit : undefined,
    );
    if (ensured.kind !== "ensured")
      return folder(at, { kind: "kept", at, why: faultWords(ensured) });
    const read = await repo.read(ensured.dir, at, pin, signal);
    if (read.kind === "placed")
      return { kind: "placed", at, remote, commit: read.commit };
    if (read.kind === "refreshed")
      return { kind: "refreshed", at, commit: read.commit };
    if (read.kind === "emptied")
      return folder(at, { kind: "emptied", at, why: faultWords(read.fault) });
    return folder(at, { kind: "kept", at, why: faultWords(read) });
  };

  const givenUp = (at: string, signal: AbortSignal): Promise<Reading> => {
    const ended = Promise.withResolvers<Reading>();
    const stop = (): void =>
      ended.resolve({ kind: "kept", at, why: thrownWords(signal.reason) });
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    return ended.promise;
  };

  const read = (
    owner: TendyId,
    remote: Remote | null,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const at = pathOf(owner);
    const answer = (
      remote === null ? cleared(at, signal) : reading(at, remote, pin, signal)
    ).catch((error: unknown) =>
      folder(at, { kind: "kept", at, why: thrownWords(error) }),
    );
    return signal === null
      ? answer
      : Promise.race([answer, givenUp(at, signal)]);
  };

  const unreading = async (at: string): Promise<GaveUp> => {
    const unread = await repo.unread(at, null);
    if (unread.kind !== "unread" && unread.kind !== "missing")
      return { kind: "failed", at, why: faultWords(unread) };
    if ((await files.kind(at)).kind !== "missing") await files.remove(at);
    return { kind: "unread" };
  };

  const unread = (owner: TendyId): Promise<GaveUp> => {
    const at = pathOf(owner);
    return unreading(at).catch((error: unknown) => ({
      kind: "failed",
      at,
      why: thrownWords(error),
    }));
  };

  const readers = async (): Promise<
    | {
        readonly kind: "readers";
        readonly readers: readonly {
          readonly at: string;
          readonly owner: TendyId;
        }[];
      }
    | RepoFault
  > => {
    const clones = await repo.clones();
    if (clones.kind !== "clones") return clones;
    const found: { readonly at: string; readonly owner: TendyId }[] = [];
    for (const clone of clones.clones) {
      const listed = await repo.readings(clone.dir);
      if (listed.kind !== "readings") return listed;
      for (const at of listed.readings) {
        const owner = ownerOf(at);
        if (owner !== null) found.push({ at, owner });
      }
    }
    return { kind: "readers", readers: found };
  };

  return {
    checkout,
    release,
    archive,
    giveUp,
    held,
    sweep,
    read,
    unread,
    readers,
    standing,
    holds,
  };
};

export const sweepEvery = async (
  kept: Pick<Worktrees, "sweep">,
  fate: (owner: TendyId) => Fate,
  clock: Timers,
  report: Report,
  log: Diagnostics["log"],
  found: Strays["found"],
  clear: (signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
): Promise<void> => {
  while (!signal.aborted) {
    const answer = await kept
      .sweep(fate, signal)
      .catch(
        (error: unknown) =>
          ({ kind: "refused", why: thrownWords(error) }) as const,
      );
    if (answer.kind !== "swept")
      report("sweeping worktrees", new Error(faultWords(answer)));
    const swept = answer.kind === "swept" ? answer.swept : [];
    for (const one of swept) {
      const given = givenOf(one.given);
      if (given.kind === "kept")
        report(
          `the worktree ${one.at} of ${one.owner} was kept`,
          new Error(given.why),
        );
      if (given.kind === "removed")
        log({
          kind: "worktree",
          reason: "removed",
          subject: one.at,
          words: `${one.at} removed, its Tendy ended`,
        });
      if (given.kind === "archived")
        log({
          kind: "worktree",
          reason: "archived",
          subject: one.at,
          words: `${one.at} archived to ${given.ref} and removed, its Tendy ended`,
        });
    }
    if (answer.kind === "swept") found(answer.strangers);
    await clear(signal);
    await sleep(clock, SWEEP_EVERY_MS, signal).catch(() => undefined);
  }
};

export type Stray = Stranger & { readonly since: number };

export type StrayGiven =
  | { readonly kind: "removed"; readonly at: string }
  | { readonly kind: "unpushed"; readonly at: string; readonly commits: number }
  | { readonly kind: "dirty"; readonly at: string }
  | { readonly kind: "known"; readonly owner: TendyId }
  | { readonly kind: "none"; readonly owner: TendyId }
  | { readonly kind: "failed"; readonly owner: TendyId; readonly why: string };

export type Strays = {
  found(strangers: readonly Stranger[]): void;
  shown(): readonly Stray[];
  release(owner: TendyId, signal: AbortSignal | null): Promise<StrayGiven>;
};

export const strays = (
  kept: Pick<Worktrees, "held" | "readers" | "release" | "unread">,
  fate: (owner: TendyId) => Fate,
  clock: Pick<Clock, "now">,
): Strays => {
  let seen = new Map<string, Stray>();

  const removed = (at: string): StrayGiven => {
    seen.delete(at);
    return { kind: "removed", at };
  };

  const released = async (
    owner: TendyId,
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<StrayGiven> => {
    const answer = await kept.release(worktree, signal);
    if (answer.kind === "unpushed")
      return {
        kind: "unpushed",
        at: worktree.at,
        commits: answer.commits.length,
      };
    if (answer.kind === "dirty") return { kind: "dirty", at: worktree.at };
    if (answer.kind === "removed" || answer.kind === "missing")
      return removed(worktree.at);
    return { kind: "failed", owner, why: faultWords(answer) };
  };

  const unread = async (owner: TendyId, at: string): Promise<StrayGiven> => {
    const answer = await kept.unread(owner);
    return answer.kind === "failed"
      ? { kind: "failed", owner, why: answer.why }
      : removed(at);
  };

  const giving = async (
    owner: TendyId,
    signal: AbortSignal | null,
  ): Promise<StrayGiven> => {
    if (fate(owner) !== "unknown") return { kind: "known", owner };
    const held = await kept.held();
    if (held.kind !== "held")
      return { kind: "failed", owner, why: faultWords(held) };
    const tree = held.held.find((one) => one.owner === owner);
    if (tree !== undefined) return released(owner, tree.worktree, signal);
    const reading = await kept.readers();
    if (reading.kind !== "readers")
      return { kind: "failed", owner, why: faultWords(reading) };
    const reader = reading.readers.find((one) => one.owner === owner);
    return reader === undefined
      ? { kind: "none", owner }
      : unread(owner, reader.at);
  };

  return {
    found: (strangers) => {
      const now = clock.now();
      seen = new Map(
        strangers.map((one) => [
          one.at,
          seen.get(one.at) ?? { ...one, since: now },
        ]),
      );
    },
    shown: () => [...seen.values()],
    release: (owner, signal) =>
      giving(owner, signal).catch((error: unknown) => ({
        kind: "failed",
        owner,
        why: thrownWords(error),
      })),
  };
};
