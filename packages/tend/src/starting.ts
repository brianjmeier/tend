import type { Answer, RoleId, TendyId, TendyStart } from "../../protocol/src/index"
import { refused } from "./answers"
import { givenRoleRefusal, type Code } from "./holding"
import { getTendy, type Roster } from "./ports"
import { HOME_STANDS_IN_NO_GARDEN, PLACES, type Place } from "./tend"

export type Briefed = (role: RoleId, brief: string, parent: TendyId) => Answer | null

export const tendyStartRefusal = (roster: Roster, code: Pick<Code, "role">, by: TendyId, input: TendyStart, briefed: Briefed): Place | Answer => {
  const own = getTendy(roster, by)
  if (own === null) return refused("denied", `a Tendy starts another only while it stands on the roster, and ${by} does not`)
  if (input.brief.trim() === "") return refused("invalid", "a start needs a brief: say what the new Tendy should do")
  const place = PLACES.find((one) => (one === "inside" ? own.id : own.parent) === input.parent)
  if (place === undefined) return refused("denied", own.parent === null ? `${HOME_STANDS_IN_NO_GARDEN}, under its own id ${own.id}; ${input.parent} is not it` : `a Tendy starts another inside its own garden, under its own id ${own.id}, or beside itself in the garden it stands in, under ${own.parent}; ${input.parent} is neither`)
  return givenRoleRefusal(code, own.role, input.role) ?? briefed(input.role, input.brief, input.parent) ?? place
}

export const onceRefusal = (input: TendyStart): Answer | null => (input.once !== null && input.once.trim() === "" ? refused("invalid", "a start made once needs a key: a word of your own that names this one start") : null)
