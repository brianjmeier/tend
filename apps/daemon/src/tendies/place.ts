import { REPOSITORY, type Answer, type SettingId, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Role } from "../../../../packages/tend/src/role"
import { repositoryOf } from "../../../../packages/tend/src/repository"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"

export type Place = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly remote: Remote } | { readonly kind: "reading"; readonly remote: Remote | null }

export type Reader = { readonly kind: "person" } | { readonly kind: "tendy"; readonly chooses: string | null; readonly roles: readonly string[] }

export type Placing = Place | Extract<Answer, { readonly kind: "refused" }>

export const placeOf = (
  role: Pick<Role, "id" | "worksIn">,
  garden: TendyId,
  setting: (garden: TendyId, id: SettingId) => SettingValue | null,
  named: (garden: TendyId) => string | null,
  _reader: Reader,
): Placing => {
  if (role.worksIn.kind === "folder") return { kind: "folder" }
  const value = repositoryOf(setting(garden, REPOSITORY))
  const own = named(garden)
  const name = own ?? "Home"
  const above = own === null ? "" : ", nor any garden above it"
  if (value === "" && role.worksIn.kind === "reading") return { kind: "reading", remote: null }
  if (value === "") return { kind: "refused", refusal: refusal("invalid", `${name} has no repository chosen${above}, and a ${role.id} works in a worktree of one: choose the repository on ${name}'s board, then start it again`) }
  const parsed = typeof value === "string" ? parseRemote(value) : null
  if (typeof parsed !== "string") return { kind: "refused", refusal: refusal("invalid", `The repository ${name} works in is ${JSON.stringify(value)}, which is not a repository git can fetch: choose another on ${name}'s board`) }
  return role.worksIn.kind === "reading" ? { kind: "reading", remote: parsed } : { kind: "worktree", remote: parsed }
}
