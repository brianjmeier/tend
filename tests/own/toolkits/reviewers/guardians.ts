import { flag, list, text, union, whole, type Decoder } from "tend"

import { shape } from "./intake"
import { awayWords, keptWords, NO_SHARED_PATHS, notTakingWords, noWorktreeWords, sharedFilesWords, sharedFoldersWords } from "./words"

export type Work = { readonly kind: "worktree"; readonly remote: string; readonly branch: string; readonly paths: readonly string[]; readonly cut: boolean } | { readonly kind: "none" } | { readonly kind: "unread"; readonly why: string }

export type Seen = { readonly tendy: string; readonly name: string; readonly distance: number; readonly machine: string; readonly work: Work }

export const seen: Decoder<Seen> = shape<Seen>({ tendy: text, name: text, distance: whole, machine: text, work: union<Work>({ worktree: { remote: text, branch: text, paths: list(text), cut: flag }, none: {}, unread: { why: text } }) })

export type Repository = { readonly owner: string; readonly repo: string }

export type Pull = {
  readonly watcher: string
  readonly machine: string
  readonly repository: Repository
  readonly branch: string
  readonly paths: readonly string[]
}

export type Known = {
  readonly seen: readonly Seen[]
  readonly taking: readonly string[]
  readonly kept: Readonly<Record<string, number>>
}

export type Pick = { readonly kind: "guardian"; readonly tendy: string; readonly name: string; readonly reason: string } | { readonly kind: "none"; readonly why: string }

type Working = Seen & { readonly work: Extract<Work, { readonly kind: "worktree" }> }

type Ranked = { readonly one: Working; readonly files: readonly string[]; readonly folders: readonly string[]; readonly kept: number }

const GITHUB_REPOSITORY = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i

export const repositoryIn = (address: string): Repository | null => {
  const found = GITHUB_REPOSITORY.exec(address.trim())
  return found === null ? null : { owner: found[1]!, repo: found[2]! }
}

const sameRepository = (one: Repository | null, other: Repository): boolean => one !== null && one.owner.toLowerCase() === other.owner.toLowerCase() && one.repo.toLowerCase() === other.repo.toLowerCase()

const isWorking = (one: Seen): one is Working => one.work.kind === "worktree"

// The Tendy on the pull request's own branch is its author: it never guards its own work.
export const eligibleOf = (pull: Pull, all: readonly Seen[]): readonly Working[] =>
  all.filter(isWorking).filter((one) => one.tendy !== pull.watcher && sameRepository(repositoryIn(one.work.remote), pull.repository) && one.work.branch !== pull.branch)

const foldersOf = (path: string): readonly string[] => {
  const parts = path.split("/").slice(0, -1)
  return parts.slice(1).map((_, at) => parts.slice(0, at + 2).join("/"))
}

const deepFolders = (paths: readonly string[]): ReadonlySet<string> => new Set(paths.flatMap(foldersOf))

// A path most Tendies change, a lockfile or a shared index, says nothing about who knows this change: more than half the candidates, and at least three, leave it out.
const crowdedOf = (paths: readonly string[], candidates: readonly Working[]): ReadonlySet<string> =>
  new Set(
    paths.filter((path) => {
      const changing = candidates.filter((one) => one.work.paths.includes(path)).length
      return changing >= 3 && changing * 2 > candidates.length
    }),
  )

const rankedOf = (paths: readonly string[], crowded: ReadonlySet<string>, kept: Known["kept"]) => (one: Working): Ranked => {
  const compared = paths.filter((path) => !crowded.has(path))
  const own = one.work.paths.filter((path) => !crowded.has(path))
  const theirs = deepFolders(own)
  return { one, files: compared.filter((path) => own.includes(path)), folders: [...deepFolders(compared)].filter((folder) => theirs.has(folder)), kept: kept[one.tendy] ?? 0 }
}

const before = (one: Ranked, other: Ranked): number =>
  other.files.length - one.files.length || other.folders.length - one.folders.length || other.kept - one.kept || one.one.distance - other.one.distance || one.one.name.localeCompare(other.one.name)

const sharesAny = (one: Ranked): boolean => one.files.length > 0 || one.folders.length > 0

const bestOf = (all: readonly Ranked[]): Ranked | null => [...all].filter(sharesAny).sort(before)[0] ?? null

const reasonOf = (best: Ranked): string => {
  const basis = best.files.length > 0 ? sharedFilesWords(best.files) : sharedFoldersWords(best.folders)
  return best.kept > 0 ? `${basis}; ${keptWords(best.kept)}` : basis
}

const leftOutWhy = (pull: Pull, left: Ranked | null): string => {
  if (left === null) return NO_SHARED_PATHS
  return left.one.machine === pull.machine ? notTakingWords(left.one.name) : awayWords(left.one.name, left.one.machine)
}

export const guardianOf = (pull: Pull, known: Known): Pick => {
  const eligible = eligibleOf(pull, known.seen)
  if (eligible.length === 0) return { kind: "none", why: noWorktreeWords(`${pull.repository.owner}/${pull.repository.repo}`) }
  const isCandidate = (one: Working): boolean => one.machine === pull.machine && known.taking.includes(one.tendy)
  const candidates = eligible.filter(isCandidate)
  const rank = rankedOf(pull.paths, crowdedOf(pull.paths, candidates), known.kept)
  const best = bestOf(candidates.map(rank))
  if (best !== null) return { kind: "guardian", tendy: best.one.tendy, name: best.one.name, reason: reasonOf(best) }
  return { kind: "none", why: leftOutWhy(pull, bestOf(eligible.filter((one) => !isCandidate(one)).map(rank))) }
}

export type Guard =
  | { readonly kind: "would"; readonly head: string; readonly round: number; readonly tendy: string; readonly name: string; readonly reason: string }
  | { readonly kind: "asked"; readonly head: string; readonly round: number; readonly tendy: string; readonly name: string; readonly reason: string; readonly since: number }
  | { readonly kind: "taken"; readonly head: string; readonly round: number; readonly tendy: string; readonly name: string; readonly reason: string; readonly reviewer: string }
  | { readonly kind: "here"; readonly head: string; readonly round: number; readonly why: string }

const AT = { head: text, round: whole }

const PICKED = { ...AT, tendy: text, name: text, reason: text }

export const guard: Decoder<Guard> = union<Guard>({ would: PICKED, asked: { ...PICKED, since: whole }, taken: { ...PICKED, reviewer: text }, here: { ...AT, why: text } })
