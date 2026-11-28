import type { From, GardenRepository, RoleId, TendyId } from "../../protocol/src/index"
import type { Data } from "./index"
import { nameIn } from "./waiting"

export const backWords = (above: From): string => (above.kind === "chosen" ? "Use what is above" : "Use the default")

export type RepositoryLine = {
  readonly garden: TendyId
  readonly value: string
  readonly from: string | null
  readonly back: string | null
  readonly title: string
  readonly where: string
}

export type RepositoryWords = { readonly shown: string; readonly press: string }

export const repositoryWordsOf = (line: RepositoryLine): RepositoryWords => (line.value === "" ? { shown: "No repository chosen", press: "Choose a repository" } : { shown: line.value, press: "Change the repository" })

const isAbove = (from: From, garden: TendyId): from is Extract<From, { readonly kind: "chosen" }> => from.kind === "chosen" && from.at !== garden

const isHere = (from: From, garden: TendyId): boolean => from.kind === "chosen" && from.at === garden

export const repositoryOfGarden = (data: Data, garden: TendyId): GardenRepository | null => data.repositories.find((one) => one.garden === garden) ?? null

export const repositoryLineOf = (data: Data, garden: TendyId): RepositoryLine | null => {
  const kept = repositoryOfGarden(data, garden)
  if (kept === null) return null
  const name = nameIn(data, garden)
  return {
    garden,
    value: kept.repository,
    from: isAbove(kept.from, garden) && kept.repository !== "" ? `from ${nameIn(data, kept.from.at)}` : null,
    back: isHere(kept.from, garden) ? backWords(kept.above) : null,
    title: `The repository ${name}'s Tendies work in`,
    where: `${name}'s machine`,
  }
}

export type SpawnRepository = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly words: string } | { readonly kind: "asks"; readonly title: string; readonly words: string; readonly where: string }

export const spawnRepositoryOf = (data: Data, garden: TendyId, role: RoleId): SpawnRepository => {
  const worksIn = data.roles.find((one) => one.id === role)?.worksIn
  if (worksIn !== "worktree") return { kind: "folder" }
  const kept = repositoryOfGarden(data, garden)
  const name = nameIn(data, garden)
  if (kept !== null && kept.repository !== "") return { kind: "worktree", words: `Works in a worktree of ${kept.repository}` }
  return { kind: "asks", title: `The repository ${name}'s Tendies work in`, words: `${name} has none yet. The one you choose is kept for ${name}.`, where: `${name}'s machine` }
}

export const repositoryName = (repository: string): string => repository.replace(/\/+$/, "").split(/[/:]/).at(-1)!.replace(/\.git$/, "")

export const repositoryNeeded = (repository: SpawnRepository, given: string): boolean => repository.kind === "asks" && given.trim() === ""
