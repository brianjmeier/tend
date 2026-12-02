import { REPOSITORY, type Answer, type SettingId, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Role } from "../../../../packages/tend/src/role"
import { repositoryOf } from "../../../../packages/tend/src/repository"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"

export type Place = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly remote: Remote } | { readonly kind: "reading"; readonly remote: Remote | null }

export type Reader = { readonly kind: "person" } | { readonly kind: "tendy"; readonly chooses: string | null; readonly roles: readonly string[] }

export type Placing = Place | Extract<Answer, { readonly kind: "refused" }>

const oneOf = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`)

const choosing = (name: string, home: boolean, chooses: string | null): string => {
  if (home) return "Home's is the person's to choose, so for work in a repository start a garden inside Home and choose its repository with garden.chooseRepository, naming that garden"
  if (chooses === null) return `it is chosen by the Tendy that heads ${name}, or by the person on ${name}'s board`
  return `choose one with garden.chooseRepository, garden ${JSON.stringify(chooses)} and a repository garden.repositories lists as held, then start it again`
}

const unplacedWords = (roles: readonly string[]): string => (roles.length === 0 ? "You can start no role that works without a worktree" : `A role that works in no worktree needs no repository: ${oneOf(roles)}`)

const unchosenWords = (name: string, home: boolean, reader: Reader): string => {
  if (reader.kind === "person") return `choose the repository on ${name}'s board, then start it again`
  return `${choosing(name, home, reader.chooses)}. ${unplacedWords(reader.roles)}`
}

export const placeOf = (
  role: Pick<Role, "id" | "worksIn">,
  garden: TendyId,
  setting: (garden: TendyId, id: SettingId) => SettingValue | null,
  named: (garden: TendyId) => string | null,
  reader: Reader,
): Placing => {
  if (role.worksIn.kind === "folder") return { kind: "folder" }
  const value = repositoryOf(setting(garden, REPOSITORY))
  const own = named(garden)
  const name = own ?? "Home"
  const above = own === null ? "" : ", nor any garden above it"
  if (value === "" && role.worksIn.kind === "reading") return { kind: "reading", remote: null }
  if (value === "") return { kind: "refused", refusal: refusal("invalid", `${name} has no repository chosen${above}, and a ${role.id} works in a worktree of one: ${unchosenWords(name, own === null, reader)}`) }
  const parsed = typeof value === "string" ? parseRemote(value) : null
  if (typeof parsed !== "string") return { kind: "refused", refusal: refusal("invalid", `The repository ${name} works in is ${JSON.stringify(value)}, which is not a repository git can fetch: choose another on ${name}'s board`) }
  return role.worksIn.kind === "reading" ? { kind: "reading", remote: parsed } : { kind: "worktree", remote: parsed }
}
