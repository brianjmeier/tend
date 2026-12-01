import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import type { Repo, RepoFault } from "../../../../packages/repo/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { TendyLookup } from "../../../../packages/tend/src/ports"
import { wordsOf } from "../../../../packages/tend/src/tend"
import { branchRef, type Branch, type Push } from "../../../../packages/world/src/index"

export type Moving = { readonly kind: "branch"; readonly branch: Branch } | { readonly kind: "own" }

export type Here = { readonly kind: "worktree"; readonly remote: string; readonly branch: Branch } | { readonly kind: "none"; readonly why: string }

export type WorktreeActs = {
  here(tendy: TendyId): Promise<Here>
  move(tendy: TendyId, to: Moving, signal: AbortSignal): Promise<Answer>
  push(tendy: TendyId, push: Push, signal: AbortSignal): Promise<Answer>
  squash(tendy: TendyId, base: Branch, message: string, signal: AbortSignal): Promise<Answer>
}

type Found = { readonly kind: "worktree"; readonly at: string; readonly branch: Branch } | { readonly kind: "refused"; readonly answer: Answer }

const faulted = (fault: RepoFault): Answer => {
  if (fault.kind === "unreachable") return refused("unreachable", fault.why)
  if (fault.kind === "missing") return refused("gone", `${fault.path} is not there`)
  if (fault.kind === "taken") return refused("invalid", `${fault.branch} is checked out at ${fault.at}`)
  if (fault.kind === "rejected") return refused("invalid", `${fault.to} was rejected: ${fault.why}`)
  if (fault.kind === "dirty") return refused("invalid", `${fault.path} has changes that are not committed`)
  return refused("denied", fault.why)
}

export const worktreeActs = (lookup: Pick<TendyLookup, "get">, repo: Repo): WorktreeActs => {
  const worktreeOf = async (tendy: TendyId): Promise<Found> => {
    const no = (answer: Answer): Found => ({ kind: "refused", answer })
    const entry = lookup.get(tendy)
    if (entry === null) return no(refused({ kind: "unknown", closest: [] }, `no Tendy ${tendy} is on the roster`))
    if (entry.worktree === null) return no(refused("invalid", `${entry.name} has no worktree`))
    const clones = await repo.clones()
    if (clones.kind !== "clones") return no(faulted(clones))
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir)
      if (listed.kind !== "worktrees") return no(faulted(listed))
      const found = listed.worktrees.find((one) => one.at === entry.worktree)
      if (found !== undefined) return { kind: "worktree", at: found.at, branch: found.branch }
    }
    return no(refused("gone", `the repository lists no worktree at ${entry.worktree}, where ${entry.name}'s should be`))
  }

  return {
    here: async () => ({ kind: "none", why: "not yet" }),
    move: async () => refused("invalid", "not yet"),
    push: async (tendy, push, signal) => {
      const from = await worktreeOf(tendy)
      if (from.kind === "refused") return from.answer
      const own = branchRef(from.branch)
      if (push.to !== own) return refused("denied", `this worktree may push only ${own}, the branch it holds, not ${push.to}`)
      const pushed = await repo.push(from.at, push, signal)
      return pushed.kind === "pushed" ? done("pushed", push.to) : faulted(pushed)
    },
    squash: async (tendy, base, message, signal) => {
      const from = await worktreeOf(tendy)
      if (from.kind === "refused") return from.answer
      if (signal.aborted) return refused("gone", `the call was cancelled: ${wordsOf(signal.reason)}`)
      const squashed = await repo.squash(from.at, base, message)
      return squashed.kind === "squashed" ? done("squashed", squashed.commit) : faulted(squashed)
    },
  }
}
