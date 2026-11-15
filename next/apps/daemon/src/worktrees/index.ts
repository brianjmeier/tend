import { TendyId } from "../../../../packages/protocol/src/index"
import type { Remote, Repo, RepoFault, Worktree } from "../../../../packages/repo/src/index"
import { parseRefName, type Branch, type CommitId, type RefName } from "../../../../packages/world/src/index"

export type CheckoutSpec = { readonly remote: Remote; readonly branch: Branch }

export type Held = { readonly owner: TendyId; readonly remote: Remote; readonly worktree: Worktree }

export type CheckedOut = { readonly kind: "checked-out"; readonly worktree: Worktree } | { readonly kind: "branch-held"; readonly by: TendyId } | RepoFault

export type Released = { readonly kind: "removed" } | { readonly kind: "unpushed"; readonly commits: readonly CommitId[] } | RepoFault

export type Swept = { readonly at: string; readonly owner: TendyId; readonly released: Released }

export type Worktrees = {
  checkout(owner: TendyId, spec: CheckoutSpec, signal: AbortSignal | null): Promise<CheckedOut>
  release(worktree: Worktree, signal: AbortSignal | null): Promise<Released>
  archive(worktree: Worktree, signal: AbortSignal | null): Promise<{ readonly kind: "archived"; readonly ref: RefName } | RepoFault>
  held(): Promise<{ readonly kind: "held"; readonly held: readonly Held[] } | RepoFault>
  sweep(live: readonly TendyId[], signal: AbortSignal | null): Promise<{ readonly kind: "swept"; readonly swept: readonly Swept[] } | RepoFault>
}

const rootRefusal = (root: string): string | null => {
  const segments = root.split("/").slice(1)
  if (!root.startsWith("/")) return `the worktree root ${JSON.stringify(root)} is not an absolute path`
  if (segments.some((segment) => segment === "")) return `the worktree root ${JSON.stringify(root)} has an empty segment`
  if (segments.some((segment) => segment.startsWith("."))) {
    return `the worktree root ${JSON.stringify(root)} has a dot-folder segment, so ignore rules a repository writes for its own tree (.local/, .cache/) would match its worktrees' paths`
  }
  return null
}

const given = (signal: AbortSignal | null): void => {
  if (signal !== null && signal.aborted) throw signal.reason
}

export const worktrees = (repo: Repo, root: string): Worktrees | { readonly kind: "refused"; readonly why: string } => {
  const why = rootRefusal(root)
  if (why !== null) return { kind: "refused", why }

  const pathOf = (owner: TendyId): string => `${root}/${owner}`

  const ownerOf = (at: string): TendyId | null => {
    if (!at.startsWith(`${root}/`)) return null
    const parsed = TendyId.parse(at.slice(root.length + 1))
    return parsed.kind === "id" ? parsed.id : null
  }

  const held = async (): Promise<{ readonly kind: "held"; readonly held: readonly Held[] } | RepoFault> => {
    const clones = await repo.clones()
    if (clones.kind !== "clones") return clones
    const found: Held[] = []
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir)
      if (listed.kind !== "worktrees") return listed
      for (const worktree of listed.worktrees) {
        const owner = ownerOf(worktree.at)
        if (owner !== null) found.push({ owner, remote: clone.remote, worktree })
      }
    }
    return { kind: "held", held: found }
  }

  const checkout = async (owner: TendyId, spec: CheckoutSpec, signal: AbortSignal | null): Promise<CheckedOut> => {
    const ensured = await repo.ensure(spec.remote, signal)
    if (ensured.kind !== "ensured") return ensured
    given(signal)
    const worktree = { at: pathOf(owner), branch: spec.branch }
    const listed = await repo.worktrees(ensured.dir)
    if (listed.kind !== "worktrees") return listed
    if (listed.worktrees.some((each) => each.at === worktree.at && each.branch === worktree.branch)) return { kind: "checked-out", worktree }
    const added = await repo.addWorktree(ensured.dir, spec.branch, worktree.at)
    if (added.kind === "added") return { kind: "checked-out", worktree }
    const by = added.kind === "taken" ? ownerOf(added.at) : null
    return by === null ? added : { kind: "branch-held", by }
  }

  const release = async (worktree: Worktree, signal: AbortSignal | null): Promise<Released> => {
    const unpushed = await repo.unpushed(worktree.at, signal)
    if (unpushed.kind === "unpushed" && unpushed.commits.length > 0) return unpushed
    if (unpushed.kind !== "unpushed" && unpushed.kind !== "missing") return unpushed
    const removed = await repo.removeWorktree(worktree.at)
    return removed.kind === "missing" ? { kind: "removed" } : removed
  }

  const archive = async (worktree: Worktree, signal: AbortSignal | null): Promise<{ readonly kind: "archived"; readonly ref: RefName } | RepoFault> => {
    const owner = ownerOf(worktree.at)
    if (owner === null) return { kind: "refused", why: `${worktree.at} is not a worktree under ${root}, so no Tendy owns it` }
    const ref = parseRefName(`refs/tend/archive/${owner}/${worktree.branch}`)
    if (typeof ref !== "string") return { kind: "refused", why: `${ref.text} is not a ${ref.name}` }
    const pushed = await repo.push(worktree.at, { to: ref, lease: null }, signal)
    return pushed.kind === "pushed" ? { kind: "archived", ref } : pushed
  }

  const sweep = async (live: readonly TendyId[], signal: AbortSignal | null): Promise<{ readonly kind: "swept"; readonly swept: readonly Swept[] } | RepoFault> => {
    const all = await held()
    if (all.kind !== "held") return all
    const keep = new Set(live)
    const swept: Swept[] = []
    for (const each of all.held) {
      if (!keep.has(each.owner)) swept.push({ at: each.worktree.at, owner: each.owner, released: await release(each.worktree, signal) })
    }
    return { kind: "swept", swept }
  }

  return { checkout, release, archive, held, sweep }
}
