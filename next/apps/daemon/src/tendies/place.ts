import { union, type Answer, type Decoder, type SettingId, type TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Role } from "../../../../packages/tend/src/declare"
import type { SettingValue } from "../../../../packages/tend/src/tend"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"

export type Place = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly remote: Remote }

export type Placing = Place | Extract<Answer, { readonly kind: "refused" }>

const remote: Decoder<Remote> = {
  decode: (value, where, refuse) => {
    const parsed = typeof value === "string" ? parseRemote(value) : null
    return typeof parsed === "string" ? parsed : refuse(`${where} must be a repository git can fetch`)
  },
}

export const place: Decoder<Place> = union<Place>({ folder: {}, worktree: { remote } })

export const placeOf = (
  role: Pick<Role, "id" | "worksIn">,
  garden: TendyId,
  setting: (garden: TendyId, id: SettingId) => SettingValue | null,
  named: (garden: TendyId) => string | null,
): Placing => {
  if (role.worksIn.kind === "folder") return { kind: "folder" }
  const id = role.worksIn.repository
  const read = setting(garden, id)
  const value = read?.chosen ?? read?.default ?? ""
  const name = named(garden)
  const where = name === null ? "Home" : `${name} or a garden above it`
  if (value === "") return { kind: "refused", refusal: refusal("invalid", `${id} is not chosen, and a ${role.id} works in a worktree of the repository it names: choose it in Settings, under ${where}`) }
  const parsed = typeof value === "string" ? parseRemote(value) : null
  if (typeof parsed !== "string") return { kind: "refused", refusal: refusal("invalid", `${id} is ${JSON.stringify(value)}, which is not a repository git can fetch: choose another in Settings, under ${where}`) }
  return { kind: "worktree", remote: parsed }
}
