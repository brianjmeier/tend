import type {
  BranchUse,
  CheckBranch,
} from "../../../../packages/tend/src/branch";
import { TendyId, type Answer } from "../../../../packages/protocol/src/index";
import {
  nestedWords,
  oversizedWords,
  signedOutWords,
  type Leaving,
  type Repo,
  type RepoFault,
} from "../../../../packages/repo/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  alreadyAnswer,
  landedAnswer,
  movedAnswer,
} from "../../../../packages/tend/src/land";
import type { TendyLookup } from "../../../../packages/tend/src/ports";
import {
  notHeldWords,
  reservedBranchWords,
  wordsOf,
  type WorktreeMove,
} from "../../../../packages/tend/src/tend";
import {
  branchRef,
  parseBranch,
  type Branch,
  type Push,
  type BranchAt,
} from "../../../../packages/world/src/index";

export type Here =
  | {
      readonly kind: "worktree";
      readonly remote: string;
      readonly branch: Branch;
    }
  | { readonly kind: "none"; readonly why: string };

export type WorktreeActs = {
  here(tendy: TendyId): Promise<Here>;
  move(
    tendy: TendyId,
    to: WorktreeMove,
    leaving: Leaving,
    signal: AbortSignal,
  ): Promise<Answer>;
  push(tendy: TendyId, push: Push, signal: AbortSignal): Promise<Answer>;
  squash(
    tendy: TendyId,
    base: Branch,
    message: string,
    standing: BranchAt,
    signal: AbortSignal,
  ): Promise<Answer>;
  rebase(
    tendy: TendyId,
    base: Branch,
    standing: BranchAt,
    signal: AbortSignal,
  ): Promise<Answer>;
  land(tendy: TendyId, signal: AbortSignal): Promise<Answer>;
};

type Found =
  | {
      readonly kind: "worktree";
      readonly at: string;
      readonly branch: Branch;
      readonly remote: string;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

const cancelled = (signal: AbortSignal): Answer =>
  refused("gone", `the call was cancelled: ${wordsOf(signal.reason)}`);

const faulted = (fault: RepoFault): Answer => {
  if (fault.kind === "unreachable") return refused("unreachable", fault.why);
  if (fault.kind === "missing")
    return refused("gone", `${fault.path} is not there`);
  if (fault.kind === "taken")
    return refused("invalid", `${fault.branch} is checked out at ${fault.at}`);
  if (fault.kind === "rejected")
    return refused("invalid", `${fault.to} was rejected: ${fault.why}`);
  if (fault.kind === "dirty")
    return refused(
      "invalid",
      `${fault.path} has changes that are not committed`,
    );
  if (fault.kind === "signed-out")
    return refused("unreachable", signedOutWords(fault));
  if (fault.kind === "no-branch")
    return refused(
      "gone",
      `the branch ${fault.branch} is no longer in this machine's clone`,
    );
  if (fault.kind === "nested")
    return refused("invalid", nestedWords(fault.nested, fault.whole));
  if (fault.kind === "oversized")
    return refused(
      "invalid",
      oversizedWords(
        fault.files.map((one) => one.file),
        fault.most,
      ),
    );
  return refused("denied", fault.why);
};

type Write = { readonly use: BranchUse; readonly signal: AbortSignal };

export const worktreeActs = (
  lookup: Pick<TendyLookup, "get">,
  repo: Repo,
  check?: CheckBranch,
): WorktreeActs => {
  const worktreeOf = async (
    tendy: TendyId,
    write: Write | null,
  ): Promise<Found> => {
    const no = (answer: Answer): Found => ({ kind: "refused", answer });
    const entry = lookup.get(tendy);
    if (entry === null)
      return no(
        refused(
          { kind: "unknown", closest: [] },
          `no Tendy ${tendy} is on the roster`,
        ),
      );
    if (entry.worktree === null)
      return no(refused("invalid", `${entry.name} has no worktree`));
    const clones = await repo.clones();
    if (clones.kind !== "clones") return no(faulted(clones));
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir);
      if (listed.kind !== "worktrees") return no(faulted(listed));
      const found = listed.worktrees.find((one) => one.at === entry.worktree);
      if (found !== undefined) {
        if (write) {
          const conflict = await check?.(
            tendy,
            clone.remote,
            found.branch,
            write.use,
            write.signal,
          );
          if (conflict) return no(refused("denied", conflict));
        }
        return {
          kind: "worktree",
          at: found.at,
          branch: found.branch,
          remote: clone.remote,
        };
      }
    }
    return no(
      refused(
        "gone",
        `the repository lists no worktree at ${entry.worktree}, where ${entry.name}'s should be`,
      ),
    );
  };

  const leasedOf = async (
    at: string,
    push: Push,
    signal: AbortSignal,
  ): Promise<Push> => {
    if (push.lease !== null) return push;
    const tip = await repo.remoteTip(at, push.to, signal);
    return tip.kind === "tip" && tip.commit === null
      ? { ...push, lease: "absent" }
      : push;
  };

  const nameOf = (tendy: TendyId): string => lookup.get(tendy)?.name ?? tendy;

  const holderOf = (at: string): string => {
    const parsed = TendyId.parse(at.slice(at.lastIndexOf("/") + 1));
    const entry = parsed.kind === "id" ? lookup.get(parsed.id) : null;
    return entry !== null && entry.worktree === at
      ? `${entry.name}'s worktree`
      : `the worktree at ${at}`;
  };

  return {
    here: async (tendy) => {
      const found = await worktreeOf(tendy, null);
      if (found.kind === "worktree") {
        const checked = await repo.attached(found.at);
        if (checked.kind === "attached")
          return {
            kind: "worktree",
            remote: found.remote,
            branch: checked.branch,
          };
        if (checked.kind === "elsewhere")
          return { kind: "none", why: checked.why };
        const answer = faulted(checked);
        return {
          kind: "none",
          why:
            answer.kind === "refused"
              ? answer.refusal.why
              : "Git cannot verify the worktree",
        };
      }
      return {
        kind: "none",
        why:
          found.answer.kind === "refused"
            ? found.answer.refusal.why
            : `${tendy} has no worktree`,
      };
    },
    move: async (tendy, to, leaving, signal) => {
      const target =
        to.kind === "branch" || to.kind === "make"
          ? to.branch
          : parseBranch(tendy);
      if (typeof target !== "string")
        return refused("invalid", `${tendy} names no branch of its own`);
      if (
        (to.kind === "own" || to.kind === "off") &&
        lookup.get(tendy)?.worktree === null
      )
        return done("on", target);
      const from = await worktreeOf(tendy, null);
      if (from.kind === "refused") return from.answer;
      if (to.kind === "off") {
        if (from.branch !== to.branch) return done("on", from.branch);
        // Already off the PR branch. Release the assignment without touching
        // the person's private checkout. Unknown HEAD is not proof of release.
        const checked = await repo.attached(from.at);
        if (checked.kind === "elsewhere") return done("off", to.branch);
        if (checked.kind !== "attached") return faulted(checked);
      }
      const conflict = await check?.(
        tendy,
        from.remote,
        target,
        "moves",
        signal,
      );
      if (conflict) return refused("denied", conflict);
      const moved = await repo.move(
        from.at,
        target,
        to.kind === "make" ? "make" : "refuse",
        leaving,
        signal,
      );
      if (moved.kind === "moved") return done("on", target);
      if (moved.kind === "dirty")
        return refused(
          "invalid",
          `${nameOf(tendy)}'s worktree has changes that are not committed, so it stays on ${from.branch}: commit them or drop them first`,
        );
      if (moved.kind === "taken")
        return refused(
          "denied",
          reservedBranchWords(target, holderOf(moved.at)),
        );
      return faulted(moved);
    },
    push: async (tendy, push, signal) => {
      const from = await worktreeOf(tendy, null);
      if (from.kind === "refused") return from.answer;
      const own = branchRef(from.branch);
      if (push.to !== own) return refused("denied", notHeldWords(own, push.to));
      const sent = await leasedOf(from.at, push, signal);
      const conflict = await check?.(
        tendy,
        from.remote,
        from.branch,
        sent.lease === "absent" ? "creates" : "writes",
        signal,
      );
      if (conflict) return refused("denied", conflict);
      const pushed = await repo.push(from.at, sent, signal);
      return pushed.kind === "pushed"
        ? done("pushed", push.to)
        : faulted(pushed);
    },
    squash: async (tendy, base, message, standing, signal) => {
      const from = await worktreeOf(tendy, { use: "writes", signal });
      if (from.kind === "refused") return from.answer;
      if (signal.aborted) return cancelled(signal);
      const squashed = await repo.squash(from.at, base, message, standing);
      return squashed.kind === "squashed"
        ? done("squashed", squashed.commit)
        : faulted(squashed);
    },
    rebase: async (tendy, base, standing, signal) => {
      const from = await worktreeOf(tendy, { use: "writes", signal });
      if (from.kind === "refused") return from.answer;
      if (signal.aborted) return cancelled(signal);
      const rebased = await repo.rebase(from.at, base, standing, signal);
      return rebased.kind === "rebased"
        ? done("rebased", rebased.commit)
        : faulted(rebased);
    },
    land: async (tendy, signal) => {
      const from = await worktreeOf(tendy, { use: "writes", signal });
      if (from.kind === "refused") return from.answer;
      const landed = await repo.landHead(from.at, signal);
      if (landed.kind === "landed")
        return landedAnswer(landed.branch, landed.commit);
      if (landed.kind === "already")
        return alreadyAnswer(landed.branch, landed.commit);
      if (landed.kind === "moved") return movedAnswer(landed.branch);
      return faulted(landed);
    },
  };
};
