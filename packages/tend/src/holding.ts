import { closest, declaredIn, RoleId, type Answer, type CarryFault, type Carrying, type GateAnswer, type HeldFrom, type ProgramTools, type Skill, type TendyId } from "../../protocol/src/index"
import { refused } from "./answers"
import type { Listener } from "./declare"
import { carriedByOf } from "./derived"
import { callName, toolkitOf, toolOf, type CallName, type PartName, type ToolkitId, type ToolName } from "./ids"
import { getTendy, tendyCaller, type Caller, type Gated, type Roster, type RosterEntry } from "./ports"
import type { Role } from "./role"
import { withTend, type Opening, type Tend } from "./tend"
import type { OpenTool, Tool } from "./tool"
import type { Part, PartListener, PartTool, Toolkit } from "./toolkit"

export type Handed = { readonly toolkit: ToolkitId; readonly part: PartName; readonly by: TendyId }

export type HeldTool = { readonly call: CallName; readonly tool: Tool | null; readonly handed: null } | { readonly call: CallName; readonly tool: PartTool; readonly handed: Handed }

export type HeldListener = { readonly toolkit: ToolkitId; readonly listener: Listener; readonly handed: null } | { readonly toolkit: ToolkitId; readonly listener: PartListener; readonly handed: Handed }

export type Described = Pick<Tool, "says" | "input" | "onlyReads">

export type HeldWhy = { readonly toolkit: ToolkitId; readonly from: HeldFrom }

export type Held = { readonly toolkits: readonly ToolkitId[]; readonly why: readonly HeldWhy[]; readonly tools: readonly HeldTool[]; readonly listens: readonly HeldListener[]; readonly owes: readonly CallName[]; readonly skills: readonly Skill[] }

export type Holding = {
  holds(entry: RosterEntry): Held
  starting(role: RoleId, under: RosterEntry | null, handed: readonly Handed[]): Held
  everyRoleReads(call: CallName): boolean
}

type Source = (entry: RosterEntry) => Held

export type Code = {
  role(id: RoleId): Role | null
  toolkit(id: ToolkitId): Toolkit | null
}

export const NOTHING_HELD: Held = { toolkits: [], why: [], tools: [], listens: [], owes: [], skills: [] }

const toolsOf = (toolkit: Toolkit): readonly HeldTool[] => Object.keys(toolkit.tools).map((name) => ({ call: callName(toolkit.id, name as ToolName), tool: toolkit.tools[name]!, handed: null }))

type Toolkits = Pick<Code, "toolkit">

export const toolOfCall = (code: Toolkits, call: CallName): Tool | null => declaredIn<Tool>(code.toolkit(toolkitOf(call))?.tools ?? {}, toolOf(call))

export const openOfCall = (code: Toolkits, call: CallName): OpenTool | null => declaredIn(code.toolkit(toolkitOf(call))?.opens ?? {}, toolOf(call))

export const partOfToolkit = (code: Toolkits, toolkit: ToolkitId, part: string): Part | null => declaredIn(code.toolkit(toolkit)?.parts ?? {}, part)

const picked = (code: Code, call: CallName): HeldTool => ({ call, tool: toolOfCall(code, call), handed: null })

export const toolsHeld = (held: Held): readonly { readonly call: CallName; readonly tool: Described }[] => held.tools.flatMap(({ call, tool }) => (tool === null ? [] : [{ call, tool }]))

const pickedFrom = (code: Code, toolkit: ToolkitId): HeldFrom => ((code.toolkit(toolkit)?.base ?? false) === false ? { kind: "role" } : { kind: "base" })

const carryFrom = (carrying: Carrying): HeldFrom => (carrying.from.kind === "garden" ? { kind: "garden", at: carrying.from.at } : { kind: "role" })

const heldOf = (code: Code, worn: Role, carries: readonly HeldWhy[]): Held => {
  const picks = worn.tools
  const carried = carries.flatMap((why) => {
    const toolkit = code.toolkit(why.toolkit)
    return toolkit === null ? [] : [{ toolkit, why }]
  })
  const why = firstBy(
    [...picks.map(toolkitOf).map((toolkit): HeldWhy => ({ toolkit, from: pickedFrom(code, toolkit) })), ...carried.map((one) => one.why)],
    (one) => one.toolkit,
  )
  const toolkits = why.map((one) => one.toolkit)
  const listening = toolkits.flatMap((id) => (code.toolkit(id)?.listens ?? []).map((listener): HeldListener => ({ toolkit: id, listener, handed: null })))
  const based = why.filter((one) => one.from.kind === "base").flatMap((one) => code.toolkit(one.toolkit)?.skills ?? [])
  return { toolkits, why, tools: [...picks.map((call) => picked(code, call)), ...carried.flatMap((one) => toolsOf(one.toolkit))], listens: listening, owes: [], skills: [...worn.skills, ...based, ...carried.flatMap((one) => one.toolkit.skills)] }
}

const carriedBy = (code: Code, role: RoleId, kept: readonly KeptCarry[]): readonly HeldWhy[] =>
  carriedWhy(code, [role], kept)
    .filter((one) => one.role === role && one.fault === null)
    .map((one) => ({ toolkit: one.toolkit, from: carryFrom(one) }))

const wornHeld = (code: Code, role: RoleId, kept: readonly KeptCarry[]): Held => {
  const worn = code.role(role)
  return worn === null ? NOTHING_HELD : heldOf(code, worn, carriedBy(code, role, kept))
}

export const roleHeld = (code: Code, role: RoleId): Held => wornHeld(code, role, [])

const byCarrying =
  (code: () => Code, carried: (entry: RosterEntry) => readonly KeptCarry[]): Source =>
  (entry) =>
    wornHeld(code(), entry.role, carried(entry))

const firstBy = <T>(items: readonly T[], key: (item: T) => string): readonly T[] => {
  const seen = new Set<string>()
  return items.filter((item) => {
    const named = key(item)
    if (seen.has(named)) return false
    seen.add(named)
    return true
  })
}

const filledIn = (tools: readonly HeldTool[]): readonly HeldTool[] => tools.map((one) => (one.tool !== null ? one : (tools.find((other) => other.call === one.call && other.tool !== null) ?? one)))

const joined = (helds: readonly Held[]): Held => ({
  toolkits: [...new Set(helds.flatMap((held) => held.toolkits))],
  why: firstBy(
    helds.flatMap((held) => held.why),
    (one) => JSON.stringify(one),
  ),
  tools: firstBy(
    filledIn(helds.flatMap((held) => held.tools)),
    (one) => one.call,
  ),
  listens: firstBy(
    helds.flatMap((held) => held.listens),
    (one) => `${one.toolkit}.${one.listener.id}`,
  ),
  owes: [...new Set(helds.flatMap((held) => held.owes))],
  skills: firstBy(
    helds.flatMap((held) => held.skills),
    (one) => String(one.name),
  ),
})

export type Carried = { readonly role: RoleId; readonly toolkit: ToolkitId }

export const ROLES_CARRY_TITLE = "Each role's toolkits here"

export const carriedRefusal = (roles: readonly Role[], toolkits: readonly Toolkit[], pair: Carried): string | null => {
  const role = roles.find((one) => one.id === pair.role)
  if (role === undefined) return `no role is called ${JSON.stringify(pair.role)} to carry ${pair.toolkit}: the closest are ${closest(pair.role, roles.map((one) => one.id)).join(", ")}`
  if (role.carries.includes(pair.toolkit)) return `${role.id} always carries ${toolkits.find((one) => one.id === pair.toolkit)?.name ?? pair.toolkit}, so a garden does not add it`
  const toolkit = toolkits.find((one) => one.id === pair.toolkit)
  if (toolkit === undefined) return `no toolkit called ${JSON.stringify(pair.toolkit)} is loaded, and the loaded ones closest to it are ${closest(pair.toolkit, toolkits.filter(carriable).map((one) => one.id)).join(", ")}`
  if (toolkit.base) return `every role has ${toolkit.name} already, so a garden does not add it to ${pair.role}`
  return carriedByOf(toolkit) === "gardenHead" ? `${toolkit.name} is carried only by the head of a garden, as its declaration says, so a garden does not add it to ${pair.role}` : null
}

export const carriable = (toolkit: Toolkit): boolean => !toolkit.base && carriedByOf(toolkit) === "anyRole" && (Object.keys(toolkit.tools).length > 0 || toolkit.listens.length > 0)

export type KeptCarry = Carried & { readonly at: TendyId }

const faultOf = (code: Code, pair: Carried): CarryFault | null => {
  const role = code.role(pair.role)
  if (role === null) return "role"
  const toolkit = code.toolkit(pair.toolkit)
  if (toolkit === null) return "toolkit"
  if (toolkit.base) return "base"
  return role.carries.includes(pair.toolkit) ? "always" : null
}

const nameOf = (code: Code, toolkit: ToolkitId): string => code.toolkit(toolkit)?.name ?? toolkit

export const carriedWhy = (code: Code, roles: readonly RoleId[], kept: readonly KeptCarry[]): readonly Carrying[] => {
  const own = roles.flatMap((role) => (code.role(role)?.carries ?? []).map((toolkit): Carrying => ({ role, toolkit, name: nameOf(code, toolkit), from: { kind: "role" }, fault: null })))
  const keyOf = (pair: Carried): string => `${pair.role} ${pair.toolkit}`
  const also = (pair: KeptCarry): readonly TendyId[] => [...new Set(kept.filter((one) => keyOf(one) === keyOf(pair) && one.at !== pair.at).map((one) => one.at))]
  const added = firstBy(kept, keyOf).map((pair): Carrying => ({ role: pair.role, toolkit: pair.toolkit, name: nameOf(code, pair.toolkit), from: { kind: "garden", at: pair.at, also: also(pair) }, fault: faultOf(code, pair) }))
  return [...own, ...added]
}

const partHeld = (code: Code, handed: Handed, role: RoleId): Held => {
  const part = partOfToolkit(code, handed.toolkit, handed.part)
  if (part === null) return NOTHING_HELD
  const picks = code.role(role)?.tools ?? []
  const own = Object.keys(part.tools).map((name): HeldTool => ({ call: callName(handed.toolkit, name as ToolName), tool: part.tools[name]!, handed }))
  const filled = Object.keys(part.fills).filter((key) => picks.includes(key as CallName)).map((key): HeldTool => {
    const call = key as CallName
    const fill = part.fills[key]!
    const open = openOfCall(code, call) ?? fill
    return { call, tool: { says: open.says, input: open.input, onlyReads: open.onlyReads, call: fill.call }, handed }
  })
  return {
    toolkits: [handed.toolkit],
    why: [{ toolkit: handed.toolkit, from: { kind: "handed", part: handed.part, by: handed.by } }],
    tools: [...own, ...filled],
    listens: part.listens.map((listener): HeldListener => ({ toolkit: handed.toolkit, listener, handed })),
    owes: part.owes === null ? [] : [part.owes],
    skills: part.skills,
  }
}

const byHand =
  (code: () => Code, handedTo: (entry: RosterEntry) => readonly Handed[]): Source =>
  (entry) => {
    const now = code()
    return joined(handedTo(entry).map((handed) => partHeld(now, handed, entry.role)))
  }

export const holding = (code: () => Code, carried: (entry: RosterEntry) => readonly KeptCarry[], handedTo: (entry: RosterEntry) => readonly Handed[]): Holding => {
  const sources = [byCarrying(code, carried), byHand(code, handedTo)]
  return {
    holds: (entry) => joined(sources.map((source) => source(entry))),
    starting: (role, under, handed) => {
      const now = code()
      return joined([wornHeld(now, role, under === null ? [] : carried({ ...under, role })), ...handed.map((one) => partHeld(now, one, role))])
    },
    everyRoleReads: (call) => {
      const now = code()
      return now.toolkit(toolkitOf(call))?.base === true && toolOfCall(now, call)?.onlyReads === true
    },
  }
}

const ownCallWords = (gated: Exclude<Gated, { readonly kind: "tool" }>): string => (gated.kind === "command" ? `the command \`${gated.line}\`` : `its ${gated.tool}`)

export const programToolsOf = (code: Pick<Code, "role">, role: RoleId): ProgramTools => code.role(role)?.programTools ?? "none"

export const programToolsFor = (code: Pick<Code, "role">, roster: Roster, tendy: TendyId): ProgramTools => {
  const entry = getTendy(roster, tendy)
  return entry === null ? "none" : programToolsOf(code, entry.role)
}

export type RepositoryChosen = (garden: TendyId) => boolean

const readerWords = (entry: RosterEntry, tool: string, chosen: RepositoryChosen): string => {
  if (chosen(entry.id)) return `${entry.name} reads the code and does not change it, so its ${tool} did not run. Start a Tendy that works in a worktree for the change.`
  return `${entry.name}'s folder becomes a checkout of its garden's repository once one is chosen, and what is written there does not stay, so its ${tool} did not run. Choose a repository on ${entry.name}'s board, then start a Tendy that works in a worktree for the change.`
}

export const programToolRefusal = (code: Pick<Code, "role">, entry: RosterEntry, gated: Gated, chosen: RepositoryChosen): string | null => {
  if (gated.kind === "tool") return null
  const role = code.role(entry.role)
  if (role === null) return `this Tendy's role, ${entry.role}, is not in the loaded code, so ${ownCallWords(gated)} did not run: it runs its program's own tools only while its role is loaded and holds them`
  if (role.worksIn.kind === "reading" && entry.worktree !== null && gated.kind === "program" && gated.callKind === "edit") return readerWords(entry, gated.tool, chosen)
  if (role.programTools === "all") return null
  return `this Tendy's role, ${entry.role}, holds none of its program's own tools, so ${ownCallWords(gated)} did not run: it calls only Tend's tools, and this stands until its role changes`
}

export const givenRoleRefusal = (code: Pick<Code, "role">, by: RoleId, role: RoleId): Answer | null => {
  if (programToolsOf(code, by) === "all" || programToolsOf(code, role) === "none") return null
  return refused("denied", `a Tendy wearing ${by} holds none of its program's own tools, so it starts, or changes a Tendy to, only a role that also holds none, and ${role} holds them`)
}

export const notOnRoster = (tendy: TendyId): string => `no Tendy ${tendy} is on the roster, so nobody may make this call`

export const stillHeld = (code: Pick<Code, "role">, roster: Roster, tendy: TendyId, gated: Gated, chosen: RepositoryChosen): GateAnswer => {
  const entry = getTendy(roster, tendy)
  const refusing = entry === null ? notOnRoster(tendy) : programToolRefusal(code, entry, gated, chosen)
  return refusing === null ? { kind: "allow" } : { kind: "refuse", reason: refusing }
}

export const callsOf = (toolkit: Toolkit): readonly CallName[] =>
  [...new Set([...Object.keys(toolkit.tools), ...Object.keys(toolkit.opens), ...Object.values(toolkit.parts).flatMap((part) => Object.keys(part.tools))])].map((name) => callName(toolkit.id, name as ToolName))

export const owedByHanded = (code: Code, handed: readonly Handed[]): readonly CallName[] =>
  handed.flatMap((one) => {
    const owes = partOfToolkit(code, one.toolkit, one.part)?.owes ?? null
    return owes === null ? [] : [owes]
  })


export const partRefusal = (code: Code, toolkit: ToolkitId, part: PartName): Answer | null => {
  const own = code.toolkit(toolkit)
  if (partOfToolkit(code, toolkit, part) !== null) return null
  const parts = Object.keys(own?.parts ?? {})
  return refused({ kind: "unknown", closest: closest(part, parts) }, `${toolkit} has no part called ${part}: a toolkit hands only its own parts, and ${toolkit}'s are ${parts.join(", ") || "none"}`)
}

export const belowRefusal = (by: RosterEntry, to: RosterEntry): Answer | null =>
  to.parent === by.id && to.helping === null ? null : refused("denied", `${to.name} is not one level below ${by.name}: a toolkit's code hands a part to, and takes one back from, a Tendy one level below the Tendy it acts as`)

type Piece = Pick<Handed, "toolkit" | "part">

const fillsOfPiece = (code: Code, piece: Piece): readonly CallName[] => Object.keys(partOfToolkit(code, piece.toolkit, piece.part)?.fills ?? {}) as CallName[]

export const fillClash = (code: Code, name: string, pieces: readonly Piece[]): Answer | null => {
  const seen = new Map<CallName, Piece>()
  for (const piece of pieces) {
    for (const call of fillsOfPiece(code, piece)) {
      const earlier = seen.get(call)
      if (earlier !== undefined) return refused("invalid", `${name} would hold ${call} filled twice, by ${earlier.toolkit}'s part ${earlier.part} and ${piece.toolkit}'s part ${piece.part}: one part fills an open tool for a Tendy`)
      seen.set(call, piece)
    }
  }
  return null
}

export const handRefusal = (code: Code, toolkit: ToolkitId, part: PartName, by: RosterEntry, to: RosterEntry, held: readonly Handed[]): Answer | null => {
  const refusing = partRefusal(code, toolkit, part) ?? belowRefusal(by, to)
  if (refusing !== null) return refusing
  if (held.some((one) => one.toolkit === toolkit && one.part === part)) return refused("invalid", `${to.name} already holds ${toolkit}'s part ${part}`)
  return fillClash(code, to.name, [...held, { toolkit, part }])
}

export type StartFrom = "brief" | "conversation"

export type Handing = { readonly toolkit: ToolkitId; readonly parts: readonly PartName[]; readonly from: StartFrom } | null

export type Forking = { readonly starter: TendyId; readonly unforkable: "refused" | "fresh" } | null

const ENDED_HANDER = RoleId.spelled("ended")

export const handerCaller = (roster: Roster, handed: Handed): Caller => {
  const by = getTendy(roster, handed.by)
  return by === null ? { kind: "tendy", who: { kind: "tendy", tendy: handed.by }, role: ENDED_HANDER, garden: handed.by } : tendyCaller(by)
}

export const handedBy = (handed: Handed, holder: TendyId) => ({ kind: "handed", toolkit: handed.toolkit, on: holder }) as const

export const handedTool = (tool: PartTool, owner: () => Opening): Tool => ({
  says: tool.says,
  input: tool.input,
  onlyReads: tool.onlyReads,
  call: (tend: Tend, input) => withTend(owner(), (handing) => tool.call(tend, input, handing)),
})

export const handedListener = (listener: PartListener, owner: () => Opening): Listener => ({
  id: listener.id,
  every: listener.every,
  when: (tend) => withTend(owner(), (handing) => listener.when(tend, handing)),
  then: (tend, seen) => withTend(owner(), (handing) => listener.then(tend, seen, handing)),
})

export const toolOfHeld = (held: HeldTool, owner: (handed: Handed) => Opening): Tool | null => {
  if (held.handed === null) return held.tool
  const handed = held.handed
  return handedTool(held.tool, () => owner(handed))
}

export type ToolFound = { readonly tool: Tool; readonly toolkit: ToolkitId }

const foundIn = (tool: Tool | null, toolkit: ToolkitId): ToolFound | null => (tool === null ? null : { tool, toolkit })

// A tool handed to a Tendy answers its call before the one its toolkit declares.
export const heldToolFor = (holding: Holding, roster: Roster, caller: Caller, call: CallName, declared: (call: CallName) => Tool | null, hand: (handed: Handed, holder: TendyId) => Opening): ToolFound | null => {
  const entry = caller.kind === "tendy" ? getTendy(roster, caller.who.tendy) : null
  const held = entry === null ? undefined : holding.holds(entry).tools.find((one) => one.call === call && one.handed !== null)
  if (entry === null || held === undefined || held.handed === null) return foundIn(declared(call), toolkitOf(call))
  return foundIn(toolOfHeld(held, (handed) => hand(handed, entry.id)), held.handed.toolkit)
}

export const listenerOfHeld = (held: HeldListener, owner: (handed: Handed) => Opening): Listener => {
  if (held.handed === null) return held.listener
  const handed = held.handed
  return handedListener(held.listener, () => owner(handed))
}

export const openPicksOf = (code: Code, role: Role): readonly CallName[] => role.tools.filter((call) => isOpen(code, call))

export const isOpen = (code: Code, call: CallName): boolean => openOfCall(code, call) !== null

export const unfilledWords = (call: CallName): string => `${call} is an open tool a part fills, and no part you hold fills it`

export const openPickWords = (calls: readonly CallName[]): string => `picks ${calls.join(", ")}, ${calls.length === 1 ? "an open tool" : "open tools"} a part fills, so it is started only by a toolkit handing a part that fills ${calls.length === 1 ? "it" : "them"}`

export const unfilledRefusal = (code: Code, role: Role, handed: readonly Piece[]): Answer | null => {
  const clash = fillClash(code, `a ${role.id} started holding them`, handed)
  if (clash !== null) return clash
  const fills = (call: CallName): boolean => handed.some((one) => fillsOfPiece(code, one).includes(call))
  const unfilled = openPicksOf(code, role).filter((call) => !fills(call))
  return unfilled.length === 0 ? null : refused("denied", `${role.id} ${openPickWords(unfilled)}`)
}

