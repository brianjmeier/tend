import type { From, GardenRepository, TendyId } from "../../protocol/src/index"
import { rolesOn, type Data, type RoleOn } from "./index"
import { machineWords } from "./machines"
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

const NONE_ABOVE: From = { kind: "default" }

const isAbove = (from: From, garden: TendyId): from is Extract<From, { readonly kind: "chosen" }> => from.kind === "chosen" && from.at !== garden

const isHere = (from: From, garden: TendyId): boolean => from.kind === "chosen" && from.at === garden

const GONE_MACHINE = "the garden's machine"

const machineOfGarden = (data: Data, garden: TendyId): string => {
  const found = data.tendies.find((one) => one.id === garden)
  return found === undefined ? GONE_MACHINE : machineWords(data, found.machine)
}

export const repositoryOfGarden = (data: Data, garden: TendyId): GardenRepository | null => data.repositories.find((one) => one.garden === garden) ?? null

const backFrom = (data: Data, garden: TendyId, above: From): string => {
  if (above.kind === "unheard") return `Use ${nameIn(data, above.at)}'s repository, once ${machineOfGarden(data, above.at)} is heard from`
  if (above.kind === "chosen") {
    const value = repositoryOfGarden(data, above.at)?.repository ?? ""
    return value === "" ? `Use ${nameIn(data, above.at)}'s choice: no repository` : `Use ${nameIn(data, above.at)}'s repository: ${repositoryName(value)}`
  }
  const parent = data.tendies.find((one) => one.id === garden)?.parent ?? null
  return parent === null ? "Use no repository" : `Use ${nameIn(data, parent)}'s choice: no repository`
}

export const repositoryBackOf = (data: Data, garden: TendyId): string => backFrom(data, garden, repositoryOfGarden(data, garden)?.above ?? NONE_ABOVE)

export const repositoryLineOf = (data: Data, garden: TendyId): RepositoryLine | null => {
  const kept = repositoryOfGarden(data, garden)
  if (kept === null) return null
  const name = nameIn(data, garden)
  return {
    garden,
    value: kept.repository,
    from: isAbove(kept.from, garden) && kept.repository !== "" ? `from ${nameIn(data, kept.from.at)}` : null,
    back: isHere(kept.from, garden) ? backFrom(data, garden, kept.above) : null,
    title: `The repository ${name}'s Tendies work in`,
    where: machineOfGarden(data, garden),
  }
}

export type SpawnRepository = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly words: string } | { readonly kind: "asks"; readonly title: string; readonly words: string; readonly where: string }

export const spawnRepositoryOf = (data: Data, garden: TendyId, on: RoleOn): SpawnRepository => {
  const worksIn = rolesOn(data, on.machine).find((one) => one.id === on.role)?.worksIn
  if (worksIn !== "worktree") return { kind: "folder" }
  const kept = repositoryOfGarden(data, garden)
  const name = nameIn(data, garden)
  if (kept !== null && kept.repository !== "") return { kind: "worktree", words: `Works in a worktree of ${kept.repository}` }
  return { kind: "asks", title: `The repository ${name}'s Tendies work in`, words: `${name} has none yet. The one you choose is kept for ${name}.`, where: machineOfGarden(data, garden) }
}

export const repositoryName = (repository: string): string => repository.replace(/\/+$/, "").split(/[/:]/).at(-1)!.replace(/\.git$/, "")

export const repositoryNeeded = (repository: SpawnRepository, given: string): boolean => repository.kind === "asks" && given.trim() === ""
