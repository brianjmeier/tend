import { ComponentId, declaredIn, isRecord, paramsRefusal, writtenRegionFaults, RoleId, SHAPES, type Answer, type Hand, type Json, type BoundRegion, type DeclaredComponent, type DeclaredRegion, type Params, type Region, type Shape, type Skill, type TendyId } from "../../protocol/src/index"
import type { Outcome } from "./answers"
import { declared, fn, listed, listensOf, often, once, oneLine, ownedBy, spelledAs, type Fault, type Listener, type Listening, type SecretDecl, type SecretDeclaration, type SettingDecl, type SettingDeclaration } from "./declare"
import { CallName, ListenerId, PartName, PublishedName, toolkitOf, ToolkitId, toolOf } from "./ids"
import type { GatedCall, Ruling } from "./ports"
import { skillsOf, type SkillDeclaration } from "./role"
import type { Tend } from "./tend"
import { declaredOpen, declaredTool, type OpenTool, type Tool, type ToolDeclaration, type ToolInputs } from "./tool"
import { sameSchema, type InferToolInput, type ToolInputSchema } from "./tool-schema"

export type PartTool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferToolInput<Schema>, handedBy: Tend): Promise<Answer>
}

export type PartListener<T = unknown> = {
  readonly id: ListenerId
  readonly every: number
  when(tend: Tend, handedBy: Tend): Promise<T | null | false>
  then(tend: Tend, seen: T, handedBy: Tend): Promise<Outcome>
}

export type Part = {
  readonly name: PartName
  readonly tools: { readonly [name: string]: PartTool }
  readonly fills: { readonly [name: string]: PartTool }
  readonly listens: readonly PartListener[]
  readonly skills: readonly Skill[]
  readonly owes: CallName | null
}

export type PartToolDeclaration<Schema extends ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferToolInput<Schema>, handedBy: Tend) => Promise<Answer>
}

export type PartListenerDeclaration<T> = {
  readonly id: string
  readonly every: number
  readonly when: (tend: Tend, handedBy: Tend) => Promise<T | null | false>
  readonly then: (tend: Tend, seen: T, handedBy: Tend) => Promise<Outcome>
}

export type PartFill<Schema extends ToolInputSchema> = (tend: Tend, input: InferToolInput<Schema>, handedBy: Tend) => Promise<Answer>

declare const FILLED: unique symbol

export type Fill = { readonly [FILLED]: true; readonly open: OpenTool; readonly call: (tend: Tend, input: never, handedBy: Tend) => Promise<Answer> }

export const fill = <const Schema extends ToolInputSchema>(open: OpenTool<Schema>, call: NoInfer<PartFill<Schema>>): Fill => ({ open, call }) as unknown as Fill

export type PartDeclaration<A extends ToolInputs> = {
  readonly tools: { readonly [Name in keyof A]: PartToolDeclaration<A[Name]> }
  readonly fills: { readonly [call: string]: Fill }
  readonly listens: readonly PartListenerDeclaration<unknown>[]
  readonly skills: readonly SkillDeclaration[]
  readonly owes: string | null
}

export type PartInputs = { readonly [part: string]: ToolInputs }

export type Supervisor<T = unknown> = {
  readonly id: ListenerId
  when(tend: Tend, call: GatedCall): Promise<T | null | false>
  then(tend: Tend, call: GatedCall, seen: T): Promise<Ruling>
}

export const COVERS = ["owner", "garden"] as const

export type Covers = (typeof COVERS)[number]

export type Supervising = { readonly covers: Covers; readonly supervisors: readonly Supervisor[]; readonly helpers: readonly RoleId[] }

export type ReadsFor = { readonly kind: "everyone" } | { readonly kind: "garden"; readonly params: readonly string[] }

export type Published = {
  readonly name: PublishedName
  readonly shape: Shape
  readonly every: number
  readonly readsFor: ReadsFor
  read(tend: Tend, params: Params): Promise<Json>
}

export type Components = { readonly [name: string]: DeclaredComponent }

export type WrittenRegion = BoundRegion | { readonly id: string; readonly title: string | null; readonly area: DeclaredRegion["area"]; readonly component: string } | { readonly id: string; readonly title: string | null; readonly area: DeclaredRegion["area"]; readonly component: string; readonly params: Params }

export type ComponentDeclaration =
  | readonly WrittenRegion[]
  | { readonly params: readonly string[]; readonly regions: readonly WrittenRegion[] }
  | { readonly params: readonly string[]; readonly regions: readonly WrittenRegion[]; readonly template: string }

export type Templates = { readonly [name: string]: string }

export type ComponentsDeclaration = { readonly [name: string]: ComponentDeclaration }

export type Base = true | false | "withProgramTools"

export type Ending = { readonly tendy: TendyId; readonly by: Hand }

export type Toolkit<A extends ToolInputs = ToolInputs> = {
  readonly id: ToolkitId
  readonly name: string
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly tools: { readonly [Name in keyof A]: Tool<A[Name]> }
  readonly opens: { readonly [name: string]: OpenTool }
  readonly listens: readonly Listener[]
  readonly publishes: readonly Published[]
  readonly base: Base
  readonly supervises: Supervising | null
  readonly parts: { readonly [name: string]: Part }
  readonly skills: readonly Skill[]
  readonly components: Components
  readonly templates: Templates
  ended(tend: Tend, ending: Ending): Promise<void>
}

export type SupervisorDeclaration<T> = {
  readonly id: string
  readonly when: (tend: Tend, call: GatedCall) => Promise<T | null | false>
  readonly then: (tend: Tend, call: GatedCall, seen: T) => Promise<Ruling>
}

type PublishRead = (tend: Tend, params: Params) => Promise<Json>

export type PublishDeclaration = { readonly shape: string; readonly every: number; readonly read: PublishRead } | { readonly shape: string; readonly every: number; readonly params: readonly string[]; readonly read: PublishRead }

type Supervisors<Ss extends readonly unknown[]> = { readonly [K in keyof Ss]: SupervisorDeclaration<Ss[K]> }

export type SupervisingDeclaration<Ss extends readonly unknown[]> = { readonly covers: Covers; readonly supervisors: Supervisors<Ss>; readonly helpers: readonly string[] }

export type ToolkitDeclaration<A extends ToolInputs, Ls extends readonly unknown[] = readonly unknown[], Ss extends readonly unknown[] = readonly unknown[], Ps extends PartInputs = PartInputs> = {
  readonly id: string
  readonly name: string
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly tools: { readonly [Name in keyof A]: ToolDeclaration<A[Name]> | OpenTool<A[Name]> }
  readonly listens: Listening<Ls>
  readonly publishes: { readonly [name: string]: PublishDeclaration }
  readonly base: Base
  readonly supervises: SupervisingDeclaration<Ss> | null
  readonly parts: { readonly [Part in keyof Ps]: PartDeclaration<Ps[Part]> }
  readonly skills: readonly SkillDeclaration[]
  readonly components: ComponentsDeclaration
  readonly ended: (tend: Tend, ending: Ending) => Promise<void>
}

export const defineToolkit = <const A extends ToolInputs, const Ls extends readonly unknown[], const Ss extends readonly unknown[], const Ps extends PartInputs>(declaration: ToolkitDeclaration<A, Ls, Ss, Ps>): Toolkit<A> =>
  declared("toolkit", declaration.id, (fault) => {
    const id = spelledAs(ToolkitId, declaration.id, "id", fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    if ("actions" in declaration) fault("actions", "is named tools now: a toolkit holds tools, and each is what an agent calls")
    const names = Object.keys(declaration.tools)
    const declaredAs = (name: string): ToolDeclaration<ToolInputs[string]> | OpenTool => declaration.tools[name as keyof A] as ToolDeclaration<ToolInputs[string]> | OpenTool
    const openNames = names.filter((name) => declaredAs(name).call === null)
    const tools = Object.fromEntries(names.filter((name) => !openNames.includes(name)).map((name) => [name, coded(name, declaredAs(name) as ToolDeclaration<ToolInputs[string]>, fault)]))
    const opens = Object.fromEntries(openNames.map((name) => [name, declaredOpen(name, declaredAs(name) as OpenTool, fault)]))
    const listens = listensOf(declaration.listens, fault)
    const publishes = publishesOf(declaration.publishes, fault)
    const base = typeof declaration.base === "boolean" || declaration.base === "withProgramTools" ? declaration.base : fault("base", "must be true, for a toolkit every role holds; \"withProgramTools\", for one every role that holds its program's own tools holds; or false, for one a role picks")
    const supervises = supervisingOf(declaration.supervises, fault)
    const parts = partsOf(declaration.parts, { toolkit: id, opens }, fault)
    const skills = Array.isArray(declaration.skills) ? skillsOf(declaration.skills, fault) : fault("skills", SKILLS_WORDS)
    const components = componentsOf(declaration.components, id, fault)
    const templates = templatesOf(declaration.components, fault)
    const name = namedOf(declaration.name, fault)
    once([...names, ...parts.flatMap((part) => Object.keys(part.tools))], "tools and parts", fault)
    once([...listens, ...parts.flatMap((part) => part.listens)].map((listener) => listener.id), "listens and parts", fault)
    if (names.length === 0 && listens.length === 0 && publishes.length === 0 && supervises === null && parts.length === 0 && skills.length === 0 && Object.keys(components).length === 0) fault("tools", HOLDS_NOTHING)
    return { id, name, settings, secrets, tools: tools as Toolkit<A>["tools"], opens, listens, publishes, base, supervises, parts: Object.fromEntries(parts.map((part) => [part.name, part])), skills, components, templates, ended: fn(declaration.ended, "ended", fault) }
  })

const NAME_WORDS = 'must be the toolkit\'s name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr'

const namedOf = (declared: unknown, fault: Fault): string => (typeof declared === "string" && declared.trim() !== "" ? oneLine(declared, "name", fault) : fault("name", NAME_WORDS))

const HOLDS_NOTHING = "is empty, and the toolkit holds nothing else: it must hold a tool, a listener, a published value, a supervisor, a part, a skill or a component"

const SKILLS_WORDS = "must be a list of the skills every Tendy that carries this toolkit, or holds it as a base toolkit, holds, each { name, description, body }: [] when the toolkit gives none"

const COMPONENTS_WORDS = "must be a record of components, each a list of regions: {} when the toolkit declares none"

const REGIONS_WORDS = "must be a list of regions, each { id, title, area, component, source }, or { id, title, area, component } where component names a declared one as <toolkit>.<name>"

const PARAMS_WORDS = "must be a list of the parameters the component takes, each a word"

const paramsOf = (declared: unknown, field: string, words: string, fault: Fault): readonly string[] => {
  if (!Array.isArray(declared) || !declared.every((param) => typeof param === "string")) return fault(field, words)
  const refusal = paramsRefusal(declared)
  return refusal === null ? declared : fault(field, refusal)
}

const regionNamed = (region: unknown, index: number): string =>
  isRecord(region) && typeof region.id === "string" && region.id !== "" ? `the region ${JSON.stringify(region.id)}` : `region ${index + 1}`

const regionsOf = (declared: unknown, field: string, fault: Fault): readonly Region[] => {
  if (!Array.isArray(declared)) return fault(field, REGIONS_WORDS)
  const odd = declared.map((region, index) => ({ region, index, faults: writtenRegionFaults(region) })).find((one) => one.faults.length > 0)
  return odd === undefined ? (declared as readonly Region[]) : fault(field, `holds ${regionNamed(odd.region, odd.index)}, where ${odd.faults.join(", and ")}`)
}

const componentOf = (declared: unknown, field: string, fault: Fault): DeclaredComponent => {
  if (!isRecord(declared) || !Object.hasOwn(declared, "regions")) return { params: [], regions: regionsOf(declared, field, fault) }
  return { params: paramsOf(declared.params, `${field}.params`, PARAMS_WORDS, fault), regions: regionsOf(declared.regions, `${field}.regions`, fault) }
}

const componentsOf = (declared: unknown, toolkit: ToolkitId, fault: Fault): Components => {
  if (!isRecord(declared)) return fault("components", COMPONENTS_WORDS)
  return Object.fromEntries(
    Object.keys(declared).map((name) => {
      const field = `components.${name}`
      if (ComponentId.parse(`${toolkit}.${name}`).kind === "refused") return fault(field, "names no component: a component's name is one word, with no '.'")
      return [name, componentOf(declared[name], field, fault)]
    }),
  )
}

export const TEMPLATE_WORDS = "must be the description a garden started from this component shows until its Tendy writes one, written in OpenUI Lang and rooted in a Stack"

const templatesOf = (declared: ComponentsDeclaration, fault: Fault): Templates =>
  Object.fromEntries(
    Object.keys(declared).flatMap((name) => {
      const component = declared[name]
      if (!isRecord(component) || !Object.hasOwn(component, "template")) return []
      const template = (component as { readonly template: unknown }).template
      return typeof template === "string" && template.trim() !== "" ? [[name, template]] : fault(`components.${name}.template`, TEMPLATE_WORDS)
    }),
  )

const PARTS_WORDS = "must be a record of parts, each { tools, fills, listens, skills, owes }: {} when the toolkit hands none"

const owedOf = (declared: unknown, own: Opens, fault: Fault): CallName | null => {
  if (declared === null) return null
  if (typeof declared !== "string") return fault("owes", "must name the call the part owes, as toolkit.tool, or be null when it owes none")
  const parsed = CallName.parse(declared)
  return parsed.kind === "id" ? parsed.id : fault("owes", `names no call: name the call the part owes as toolkit.tool, as ${own.toolkit}.${declared}`)
}

const coded = (name: string, tool: ToolDeclaration<ToolInputs[string]>, fault: Fault): Tool => {
  if (typeof tool.call !== "function") fault(`tools.${name}.call`, "must be a function, or null for an open tool a part fills")
  return declaredTool(name, tool, fault)
}

type Opens = { readonly toolkit: ToolkitId; readonly opens: { readonly [name: string]: OpenTool } }

const fillsOf = (declared: unknown, own: Opens, fault: Fault): { readonly [name: string]: PartTool } => {
  if (typeof declared !== "object" || declared === null || Array.isArray(declared)) return fault("fills", "must be a record of the open tools the part fills: {} when it fills none")
  const fills = declared as { readonly [call: string]: Partial<Fill> | null }
  const named = Object.keys(own.opens)
  return Object.fromEntries(
    Object.keys(fills).map((key) => {
      const field = `fills.${key}`
      const parsed = CallName.parse(key)
      if (parsed.kind === "refused") return fault(field, `names no call: a part fills an open tool by its call name, as ${own.toolkit}.${key}`)
      const declaredFill = fills[key]
      const filling = typeof declaredFill === "object" && declaredFill !== null && typeof declaredFill.open === "object" && declaredFill.open !== null ? declaredFill.open : fault(field, "must be made by fill(openTool, code)")
      const open = toolkitOf(parsed.id) === own.toolkit ? declaredIn(own.opens, toolOf(parsed.id)) : filling
      if (open === null) return fault(field, `names no open tool of ${own.toolkit}: a part fills only an open tool, and ${own.toolkit} has ${named.length === 0 ? "none" : named.join(", ")}`)
      if (!sameSchema(open.input, filling.input)) return fault(field, `takes another input than the open tool ${key}`)
      const filled: PartTool = { says: filling.says, input: filling.input, onlyReads: filling.onlyReads, call: fn(declaredFill!.call as PartTool["call"], field, fault) }
      return [key, filled]
    }),
  )
}

const within =
  (prefix: string, fault: Fault): Fault =>
  (field, why) =>
    fault(`${prefix}.${field}`, why)

const partListensOf = (declared: unknown, fault: Fault): readonly PartListener[] => {
  const listens = listed<PartListenerDeclaration<unknown>>(declared, "listens", fault).map((listener, index): PartListener => {
    const field = `listens[${index}]`
    return { id: spelledAs(ListenerId, listener.id, `${field}.id`, fault), every: often(listener.every, `${field}.every`, fault), when: fn(listener.when, `${field}.when`, fault), then: fn(listener.then, `${field}.then`, fault) }
  })
  once(listens.map((listener) => listener.id), "listens", fault)
  return listens
}

const partOf = (named: string, declared: PartDeclaration<ToolInputs>, own: Opens, outer: Fault): Part => {
  const name = spelledAs(PartName, named, `parts.${named}`, outer)
  const fault = within(`parts.${name}`, outer)
  if (typeof declared !== "object" || declared === null || typeof declared.tools !== "object" || declared.tools === null) return fault("tools", "must be a record of tools: {} when the part holds none")
  const tools = Object.fromEntries(Object.keys(declared.tools).map((tool) => [tool, declaredTool(tool, declared.tools[tool] as never, fault) as unknown as PartTool]))
  const fills = fillsOf(declared.fills, own, fault)
  const listens = partListensOf(declared.listens, fault)
  const skills = skillsOf(declared.skills, fault)
  const owes = owedOf(declared.owes, own, fault)
  if (Object.keys(tools).length === 0 && Object.keys(fills).length === 0 && listens.length === 0 && skills.length === 0) fault("tools", "is empty, and the part holds nothing else: it must hold a tool, a fill, a listener or a skill")
  return { name, tools, fills, listens, skills, owes }
}

const partsOf = (declared: unknown, own: Opens, fault: Fault): readonly Part[] => {
  if (typeof declared !== "object" || declared === null || Array.isArray(declared)) return fault("parts", PARTS_WORDS)
  const parts = declared as { readonly [name: string]: PartDeclaration<ToolInputs> }
  return Object.keys(parts).map((name) => partOf(name, parts[name]!, own, fault))
}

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

const SOURCE_PARAMS_WORDS = "must be a list of the parameters a region gives the source, each a word: leave params out for a source read once for everyone"

const readsForOf = (published: PublishDeclaration, field: string, fault: Fault): ReadsFor =>
  "params" in published ? { kind: "garden", params: paramsOf(published.params, `${field}.params`, SOURCE_PARAMS_WORDS, fault) } : { kind: "everyone" }

export const SOURCE_FLOOR_MS = 60_000

const atLeastAMinute = (every: number, field: string, fault: Fault): number =>
  every >= SOURCE_FLOOR_MS ? every : fault(field, `is ${every} ms, under the floor of ${SOURCE_FLOOR_MS} ms (${SOURCE_FLOOR_MS / 1000} s) a published value is read at most once in: write ${SOURCE_FLOOR_MS} or more`)

const publishesOf = (declared: { readonly [name: string]: PublishDeclaration }, fault: Fault): readonly Published[] =>
  Object.keys(declared).map((name) => {
    const field = `publishes.${name}`
    const published = declared[name]!
    const shape = isShape(published.shape) ? published.shape : fault(`${field}.shape`, `${JSON.stringify(published.shape)} is none of ${SHAPES.join(", ")}`)
    const read = fn(published.read, `${field}.read`, fault)
    return {
      name: spelledAs(PublishedName, name, field, fault),
      shape,
      every: atLeastAMinute(often(published.every, `${field}.every`, fault), `${field}.every`, fault),
      readsFor: readsForOf(published, field, fault),
      read,
    }
  })

export const statements = (...said: readonly string[]): string => said.join("\n")
