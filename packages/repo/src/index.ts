import type { Branch, CommitId, NameRefusal, Push, RefName } from "../../world/src/index"

declare const remoteBrand: unique symbol

export type Remote = string & { readonly [remoteBrand]: "Remote" }

const MISREAD = /[\s\p{Cc}]/u

export const parseRemote = (text: string): Remote | NameRefusal =>
  text !== "" && !text.startsWith("-") && !MISREAD.test(text) ? (text as Remote) : { kind: "refused", name: "remote", text }

export type RepoDir = {
  readonly path: string
}

export const strandedWords = (branch: Branch, count: number): string =>
  count === 1
    ? `${branch} has 1 commit that is on no remote branch, so the worktree stays on ${branch}, and so does the commit`
    : `${branch} has ${count} commits that are on no remote branch, so the worktree stays on ${branch}, and so do they`

export type Leaving = "landed" | "open"

export type Underway = "rebase" | "merge" | "cherry-pick"

export const detachedWords = (branch: Branch): string =>
  `the worktree's HEAD is on no branch, so the worktree stays as it is: put any commits made there on a branch, then switch back to ${branch}`

export const underwayWords = (underway: Underway, branch: Branch): string =>
  `a ${underway} is under way in the worktree on ${branch}, so it stays there: finish it with git ${underway} --continue, or drop it with git ${underway} --abort, first`

export const defaultWords = (branch: Branch, remote: Remote): string => `${branch} is the default branch of ${remote}, and a worktree is never moved onto it`

export const absentWords = (branch: Branch, remote: Remote): string => `${remote} has no branch ${branch}`

export type Clone = {
  readonly remote: Remote
  readonly dir: RepoDir
}

export type Worktree = {
  readonly at: string
  readonly branch: Branch
}

export type Checkout = {
  readonly remote: Remote
  readonly branch: Branch
  readonly changed: boolean
  readonly unpushed: number
  readonly ahead: number
}

export type SignedOut = "missing" | "unconfirmed"

export type Origins = { readonly web: string; readonly ssh: string; readonly cli: string }

export const GITHUB: Origins = { web: "https://github.com", ssh: "github.com", cli: "gh" }

export type GithubRepository = { readonly owner: string; readonly name: string; readonly by: "web" | "ssh"; readonly address: string }

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")

const NAMED = "([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\\.git)?/?$"

const USER = "[^@/:\\s]+@"

const schemeOf = (web: string): readonly [string, string] => {
  const at = web.indexOf("://") + "://".length
  return [web.slice(0, at), web.slice(at)]
}

const formsOf = (origins: Origins): readonly (readonly [RegExp, GithubRepository["by"]])[] => {
  const [scheme, host] = schemeOf(origins.web)
  return [
    [new RegExp(`^${literal(scheme)}(?:${USER})?${literal(host)}/${NAMED}`, "i"), "web"],
    [new RegExp(`^git@${literal(origins.ssh)}:${NAMED}`, "i"), "ssh"],
    [new RegExp(`^ssh://git@${literal(origins.ssh)}/${NAMED}`, "i"), "ssh"],
  ]
}

const keptAddress = (origins: Origins, address: string, by: GithubRepository["by"]): string => {
  const [scheme] = schemeOf(origins.web)
  return by === "web" ? address.replace(new RegExp(`^(${literal(scheme)})${USER}`, "i"), "$1") : address
}

export const githubRepositoryOf = (origins: Origins, address: string): GithubRepository | null => {
  const asked = address.trim()
  for (const [form, by] of formsOf(origins)) {
    const found = form.exec(asked)
    if (found !== null) return { owner: found[1]!, name: found[2]!, by, address: keptAddress(origins, asked, by) }
  }
  return null
}

export type RepoFault =
  | { readonly kind: "unreachable"; readonly why: string }
  | { readonly kind: "missing"; readonly path: string }
  | { readonly kind: "taken"; readonly branch: Branch; readonly at: string }
  | { readonly kind: "rejected"; readonly to: RefName; readonly why: string }
  | { readonly kind: "dirty"; readonly path: string }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "signed-out"; readonly remote: Remote; readonly cli: string; readonly state: SignedOut; readonly where: string }

export type Repo = {
  ensure(remote: Remote, signal: AbortSignal | null): Promise<{ readonly kind: "ensured"; readonly dir: RepoDir } | RepoFault>
  clones(): Promise<{ readonly kind: "clones"; readonly clones: readonly Clone[] } | RepoFault>
  addWorktree(dir: RepoDir, branch: Branch, at: string): Promise<{ readonly kind: "added" } | RepoFault>
  worktrees(dir: RepoDir): Promise<{ readonly kind: "worktrees"; readonly worktrees: readonly Worktree[] } | RepoFault>
  checkout(at: string): Promise<{ readonly kind: "checkout"; readonly checkout: Checkout } | RepoFault>
  removeWorktree(at: string): Promise<{ readonly kind: "removed" } | RepoFault>
  unpushed(at: string, signal: AbortSignal | null): Promise<{ readonly kind: "unpushed"; readonly commits: readonly CommitId[] } | RepoFault>
  push(at: string, push: Push, signal: AbortSignal | null): Promise<{ readonly kind: "pushed" } | RepoFault>
  squash(at: string, base: Branch, message: string): Promise<{ readonly kind: "squashed"; readonly commit: CommitId } | RepoFault>
  move(at: string, to: Branch, leaving: Leaving, signal: AbortSignal | null): Promise<{ readonly kind: "moved"; readonly from: Branch } | RepoFault>
  read(dir: RepoDir, at: string, signal: AbortSignal | null): Promise<{ readonly kind: "placed" } | { readonly kind: "refreshed" } | { readonly kind: "emptied"; readonly fault: RepoFault } | RepoFault>
  readings(dir: RepoDir): Promise<{ readonly kind: "readings"; readonly readings: readonly string[] } | RepoFault>
  unread(at: string, signal: AbortSignal | null): Promise<{ readonly kind: "unread" } | RepoFault>
}

const signedOutReason = (fault: Extract<RepoFault, { readonly kind: "signed-out" }>): string =>
  fault.state === "missing"
    ? `${fault.cli} is not on the PATH Tend runs git with on ${fault.where}. Install ${fault.cli} there, run this, then try again:`
    : `${fault.cli} could not confirm that it is signed in to GitHub on ${fault.where} (it is not signed in there, or GitHub cannot be reached from there). To sign in, run this on ${fault.where}, then try again:`

export const signedOutWords = (fault: Extract<RepoFault, { readonly kind: "signed-out" }>): string =>
  `${fault.remote} could not be reached: Tend signs in to GitHub through GitHub's CLI, ${fault.cli}, and ${signedOutReason(fault)}\n${fault.cli} auth login`
