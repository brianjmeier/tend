import { RoleId, SHAPES, type Json, type Shape, type TendyId } from "../../protocol/src/index"
import { declared, fn, listed, listensOf, often, once, ownedBy, spelledAs, type Fault, type Listener, type Listening, type SecretDecl, type SecretDeclaration, type SettingDecl, type SettingDeclaration } from "./declare"
import { ListenerId, PublishedName, ToolkitId } from "./ids"
import type { GatedCall, Ruling } from "./ports"
import type { Tend } from "./tend"
import { declaredTool, type Tool, type ToolDeclaration, type ToolInputs } from "./tool"

export type Supervisor<T = unknown> = {
  readonly id: ListenerId
  when(tend: Tend, call: GatedCall): Promise<T | null | false>
  then(tend: Tend, call: GatedCall, seen: T): Promise<Ruling>
}

export const COVERS = ["owner", "garden"] as const

export type Covers = (typeof COVERS)[number]

export type Supervising = { readonly covers: Covers; readonly supervisors: readonly Supervisor[]; readonly helpers: readonly RoleId[] }

export type Published = {
  readonly name: PublishedName
  readonly shape: Shape
  readonly every: number
  read(tend: Tend): Promise<Json>
}

export type Toolkit<A extends ToolInputs = ToolInputs> = {
  readonly id: ToolkitId
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly tools: { readonly [Name in keyof A]: Tool<A[Name]> }
  readonly listens: readonly Listener[]
  readonly publishes: readonly Published[]
  readonly base: boolean
  readonly supervises: Supervising | null
  ended(tend: Tend, tendy: TendyId): Promise<void>
}

export type SupervisorDeclaration<T> = {
  readonly id: string
  readonly when: (tend: Tend, call: GatedCall) => Promise<T | null | false>
  readonly then: (tend: Tend, call: GatedCall, seen: T) => Promise<Ruling>
}

export type PublishDeclaration = { readonly shape: string; readonly every: number; readonly read: (tend: Tend) => Promise<Json> }

type Supervisors<Ss extends readonly unknown[]> = { readonly [K in keyof Ss]: SupervisorDeclaration<Ss[K]> }

export type SupervisingDeclaration<Ss extends readonly unknown[]> = { readonly covers: Covers; readonly supervisors: Supervisors<Ss>; readonly helpers: readonly string[] }

export type ToolkitDeclaration<A extends ToolInputs, Ls extends readonly unknown[] = readonly unknown[], Ss extends readonly unknown[] = readonly unknown[]> = {
  readonly id: string
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly tools: { readonly [Name in keyof A]: ToolDeclaration<A[Name]> }
  readonly listens: Listening<Ls>
  readonly publishes: { readonly [name: string]: PublishDeclaration }
  readonly base: boolean
  readonly supervises: SupervisingDeclaration<Ss> | null
  readonly ended: (tend: Tend, tendy: TendyId) => Promise<void>
}

export const defineToolkit = <const A extends ToolInputs, const Ls extends readonly unknown[], const Ss extends readonly unknown[]>(declaration: ToolkitDeclaration<A, Ls, Ss>): Toolkit<A> =>
  declared("toolkit", declaration.id, (fault) => {
    const id = spelledAs(ToolkitId, declaration.id, "id", fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    if ("actions" in declaration) fault("actions", "is named tools now: a toolkit holds tools, and each is what an agent calls")
    const names = Object.keys(declaration.tools)
    const tools = Object.fromEntries(names.map((name) => [name, declaredTool(name, declaration.tools[name as keyof A], fault)]))
    const listens = listensOf(declaration.listens, fault)
    const publishes = publishesOf(declaration.publishes, fault)
    const base = typeof declaration.base === "boolean" ? declaration.base : fault("base", "must be true, for a toolkit every role holds, or false, for one a role picks")
    const supervises = supervisingOf(declaration.supervises, fault)
    if (names.length === 0 && listens.length === 0 && publishes.length === 0 && supervises === null) fault("tools", HOLDS_NOTHING)
    return { id, settings, secrets, tools: tools as Toolkit<A>["tools"], listens, publishes, base, supervises, ended: fn(declaration.ended, "ended", fault) }
  })

const HOLDS_NOTHING = "is empty, and the toolkit holds nothing else: it must hold a tool, a listener, a published value or a supervisor"

const SUPERVISES_WORDS = "must be null, when the toolkit supervises nothing, or { covers, supervisors, helpers }"

const supervisorsOf = (declared: unknown, fault: Fault): readonly Supervisor[] => {
  const supervisors = listed<SupervisorDeclaration<unknown>>(declared, "supervises.supervisors", fault).map((supervisor, index): Supervisor => {
    const field = `supervises.supervisors[${index}]`
    return {
      id: spelledAs(ListenerId, supervisor.id, `${field}.id`, fault),
      when: fn(supervisor.when, `${field}.when`, fault),
      then: fn(supervisor.then, `${field}.then`, fault),
    }
  })
  if (supervisors.length === 0) fault("supervises.supervisors", "must hold at least one supervisor: a toolkit that supervises nothing says supervises: null")
  once(supervisors.map((supervisor) => supervisor.id), "supervises.supervisors", fault)
  return supervisors
}

const isCovers = (covers: unknown): covers is Covers => (COVERS as readonly unknown[]).includes(covers)

const supervisingOf = (declared: unknown, fault: Fault): Supervising | null => {
  if (declared === null) return null
  if (typeof declared !== "object") return fault("supervises", SUPERVISES_WORDS)
  const said = declared as { readonly covers?: unknown; readonly supervisors?: unknown; readonly helpers?: unknown }
  const covers = isCovers(said.covers) ? said.covers : fault("supervises.covers", `${JSON.stringify(said.covers)} is none of ${COVERS.join(", ")}: owner covers the Tendy whose call it is, garden that Tendy and every Tendy in its garden`)
  const supervisors = supervisorsOf(said.supervisors, fault)
  const helpers = listed<string>(said.helpers, "supervises.helpers", fault).map((helper, index) => spelledAs(RoleId, helper, `supervises.helpers[${index}]`, fault))
  once(helpers, "supervises.helpers", fault)
  return { covers, supervisors, helpers }
}

const isShape = (shape: string): shape is Shape => (SHAPES as readonly string[]).includes(shape)

const publishesOf = (declared: { readonly [name: string]: PublishDeclaration }, fault: Fault): readonly Published[] =>
  Object.keys(declared).map((name) => {
    const field = `publishes.${name}`
    const published = declared[name]!
    const shape = isShape(published.shape) ? published.shape : fault(`${field}.shape`, `${JSON.stringify(published.shape)} is none of ${SHAPES.join(", ")}`)
    return {
      name: spelledAs(PublishedName, name, field, fault),
      shape,
      every: often(published.every, `${field}.every`, fault),
      read: fn(published.read, `${field}.read`, fault),
    }
  })
