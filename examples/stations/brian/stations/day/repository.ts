// repository.ts — where a block's worker would start: the workspace a delegate request demands (`lib/delegate-requests`), resolved deterministically — the repository attached to the block by hand, else its ticket's as the publisher published it, else the project holding that ticket's, else a project's own, else Day's setting; a block named by words resolves none until one is attached. Only a repository Workers manages counts, on that repository's default branch, the branch Workers clones when a caller names none. Attaching one by hand — to a block, or to a row of Later — is an act in the edit history. Imports block, lib/managed-repositories, log, undo; types from later, lib/delegate-requests, lib/published-items, memory, time. No Tend value; nothing here reaches node.

import { titleOf, type Block, type BlockName } from "./block"
import type { Delegation } from "./lib/delegate-requests"
import { isManagedRepository, managedDefaultBranch, type ManagedRepositories } from "./lib/managed-repositories"
import type { LaterRow } from "./later"
import type { Items } from "./lib/published-items"
import { lineOf, refersTo } from "./log"
import type { State } from "./memory"
import type { Instant } from "./time"
import { acted, LATER_UNTOUCHED } from "./undo"

export type Workspace = Delegation["workspace"]
/** The repositories Workers manages, and the one Day's setting names for a block its item places nowhere; empty for none. */
export type DayRepositories = { catalog: ManagedRepositories; fallback: string }

export const NO_WORKSPACE: Workspace = { mode: "isolated", repository: "", branch: "" }

export const isResolved = (workspace: Workspace): boolean => workspace !== NO_WORKSPACE

const isNamed = (kind: "ticket" | "project", id: string) => (item: { kind: string; id: string }): boolean => item.kind === kind && item.id === id

const publishedFor = (name: BlockName, items: Items): string[] => {
  if (name.kind === "text") return []
  if (name.kind === "project") return items.items.filter(isNamed("project", name.id)).map((item) => item.repository)
  const own = items.items.filter(isNamed("ticket", name.id)).map((item) => item.repository)
  const holding = items.items.filter((item) => item.kind === "project" && item.tickets.some((ticket) => ticket.id === name.id)).map((item) => item.repository)
  return [...own, ...holding]
}

const candidatesOf = (block: Block, items: Items, repositories: DayRepositories): string[] => {
  const names = Object.keys(repositories.catalog)
  const sole = names.length === 1 ? names[0]! : ""
  return block.name.kind === "text"
    ? [block.repository, sole]
    : [block.repository, ...publishedFor(block.name, items), repositories.fallback, sole]
}

export const workspaceOf = (block: Block, items: Items, repositories: DayRepositories): Workspace => {
  if (Object.keys(repositories.catalog).length === 0) return { mode: "conversation" }
  const repository = candidatesOf(block, items, repositories).find((candidate) => isManagedRepository(candidate, repositories.catalog))
  if (repository === undefined) return NO_WORKSPACE
  return { mode: "isolated", repository, branch: managedDefaultBranch(repository, repositories.catalog) }
}

export const checkedRepository = (repository: string, catalog: ManagedRepositories): string => {
  if (!isManagedRepository(repository, catalog)) throw new Error(`A block's repository is one Workers manages: ${Object.keys(catalog).join(", ")}.`)
  return repository
}

/** The refusal audit: a row of Later wears a repository too, so a thing on tonight's list named by words has one to start in. */
const attachRowRepository = (state: State, row: LaterRow, repository: string, at: Instant): State => {
  if (row.purpose === "afk") throw new Error("An AFK event has no Worker repository.")
  const attached = { ...row, repository }
  const title = titleOf(row.name)
  const next = { ...state, later: state.later.map((each) => (each.id === row.id ? attached : each)), log: [...state.log, lineOf(at, `repository attached · ${title} · ${repository}`, refersTo(row.id))] }
  return acted(state, next, { what: `attached ${repository} to ${title}`, before: [], after: [], later: { before: [row], after: [attached] } }, at)
}

export const attachRepository = (state: State, id: string, repository: string, catalog: ManagedRepositories, at: Instant): State => {
  checkedRepository(repository, catalog)
  const row = state.later.find((each) => each.id === id)
  if (row !== undefined) return attachRowRepository(state, row, repository, at)
  const block = state.blocks.find((each) => each.id === id)
  if (block === undefined) throw new Error(`There is no block ${id} in the day to attach a repository to.`)
  if (block.purpose === "afk") throw new Error("An AFK event has no Worker repository.")
  const attached = { ...block, repository }
  const title = titleOf(block.name)
  const next = { ...state, blocks: state.blocks.map((each) => (each.id === id ? attached : each)), log: [...state.log, lineOf(at, `repository attached · ${title} · ${repository}`, refersTo(id))] }
  return acted(state, next, { what: `attached ${repository} to ${title}`, before: [block], after: [attached], later: LATER_UNTOUCHED }, at)
}
