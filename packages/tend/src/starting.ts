import { startAsk, type Answer, type RoleId, type TendyId, type TendyStart } from "../../protocol/src/index"
import { TIP } from "../../world/src/index"
import { derivedAsking } from "./derived"
import { refused } from "./answers"
import { givenRoleRefusal, type Code } from "./holding"
import type { ToolkitId } from "./ids"
import type { Toolkit } from "./toolkit"
import { getTendy, type Roster } from "./ports"
import { HOME_STANDS_IN_NO_GARDEN, PLACES, type Place, type Tend } from "./tend"

export const NAMED_BY_A_TENDY = "name is what the person will know the new Tendy by: give the project or the piece of work it is for, not null"

export const startsByTheTool = (port: (tend: Tend, input: TendyStart) => Promise<Answer>): Toolkit =>
  derivedAsking("tendies.start", "Garden", "anyRole", startAsk, (tend, asked) => (asked.name === null ? Promise.resolve(refused("invalid", NAMED_BY_A_TENDY)) : port(tend, { ...asked, reads: TIP, tells: "starter" })))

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

export const handedParentRefusal = (by: TendyId, input: TendyStart): Answer | null => (input.parent === by ? null : refused("invalid", `a start that hands parts starts inside your own garden, under your own id ${by}; ${input.parent} is not it`))

export const HELPER_TELLS_NOBODY = "a helper tells nobody when it finishes: start it with tells nobody, and read what it leaves in your own code"

export const helperTellsRefusal = (input: TendyStart): Answer | null => (input.tells === "nobody" ? null : refused("invalid", HELPER_TELLS_NOBODY))

export const helperParentRefusal = (toolkit: ToolkitId, owner: TendyId, input: TendyStart): Answer | null => (input.parent === owner ? null : refused("invalid", `a helper of ${toolkit} starts inside the garden ${toolkit} keeps, under ${owner}; ${input.parent} is not it`))

export const forkedElsewhereWords = (machine: string): string => `a start that carries your conversation over runs on this machine, ${machine}, where that conversation is kept: name ${machine} or no machine`

export const FORKED_ROUTE_WORDS = "a start that carries your conversation over runs where that conversation runs: name no route, or start from the brief"

export const forkedRefusal = (input: TendyStart, here: string): Answer | null => {
  if (input.machine !== null && input.machine !== here) return refused("invalid", forkedElsewhereWords(here))
  return input.route === null ? null : refused("invalid", FORKED_ROUTE_WORDS)
}

export const forkWaitingWords = (name: string, starter: string): string => `${name} starts as a fork of ${starter} once ${starter}'s turn ends: speak to it then`
