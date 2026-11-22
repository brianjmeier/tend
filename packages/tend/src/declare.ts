import {
  canWrite,
  idRefusalWords,
  isStarterBoardName,
  RoleId,
  SettingId,
  SHAPES,
  SkillName,
  STARTER_BOARD_NAMES,
  type Answer,
  type Control,
  type IdKind,
  type Json,
  type Shape,
  type Skill,
  type StarterBoardName,
  type TendyId,
} from "../../protocol/src/index"
import { InputShapeRefused, validateInputSchema, type ToolInputSchema, type InferToolInput } from "./tool-schema"
import type { Outcome } from "./answers"
import { ToolName, CallName, ListenerId, PublishedName, ToolkitId } from "./ids"
import type { GatedCall, Ruling } from "./ports"
import type { Tend } from "./tend"

export type Refuses = (value: Json) => string | null

export const refusesNothing: Refuses = () => null

export type SettingDecl = { readonly id: SettingId; readonly label: string; readonly default: Json; readonly control: Control; readonly refuses: Refuses }

export type SecretDecl = { readonly id: SettingId; readonly label: string }

export type Tool<Schema extends ToolInputSchema = ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferToolInput<Schema>): Promise<Answer>
}

export type ToolInputs = { readonly [name: string]: ToolInputSchema }

export type Listener<T = unknown> = {
  readonly id: ListenerId
  readonly every: number
  when(tend: Tend): Promise<T | null | false>
  then(tend: Tend, seen: T): Promise<Outcome>
}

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

export type WorksIn = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: SettingId }

export type WorksInDeclaration = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: string }

export type Role = {
  readonly id: RoleId
  readonly tools: readonly CallName[]
  readonly listens: readonly Listener[]
  readonly skills: readonly Skill[]
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly template: StarterBoardName
  readonly helpers: readonly RoleId[]
  readonly worksIn: WorksIn
}

export type SettingDeclaration = { readonly id: string; readonly label: string; readonly default: Json; readonly control: Control; readonly refuses: Refuses }

export type SecretDeclaration = { readonly id: string; readonly label: string }

export type ToolDeclaration<Schema extends ToolInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferToolInput<Schema>) => Promise<Answer>
}

export type ListenerDeclaration<T> = {
  readonly id: string
  readonly every: number
  readonly when: (tend: Tend) => Promise<T | null | false>
  readonly then: (tend: Tend, seen: T) => Promise<Outcome>
}

export type SupervisorDeclaration<T> = {
  readonly id: string
  readonly when: (tend: Tend, call: GatedCall) => Promise<T | null | false>
  readonly then: (tend: Tend, call: GatedCall, seen: T) => Promise<Ruling>
}

export type PublishDeclaration = { readonly shape: string; readonly every: number; readonly read: (tend: Tend) => Promise<Json> }

type Listening<Ls extends readonly unknown[]> = { readonly [K in keyof Ls]: ListenerDeclaration<Ls[K]> }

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

export type SkillDeclaration = { readonly name: string; readonly description: string; readonly body: string }

export type RoleDeclaration<Ls extends readonly unknown[] = readonly unknown[]> = {
  readonly id: string
  readonly tools: readonly string[]
  readonly listens: Listening<Ls>
  readonly skills: readonly SkillDeclaration[]
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly template: string
  readonly helpers: readonly string[]
  readonly worksIn: WorksInDeclaration
}

class Faulty extends Error {}

type Fault = (field: string, why: string) => never

const faultFor =
  (what: string, id: string): Fault =>
  (field, why) => {
    throw new Faulty(`${what} ${JSON.stringify(id)}: ${field} ${why}`)
  }

const spelledAs = <T>(kind: IdKind<T>, text: unknown, field: string, fault: Fault): T => {
  if (typeof text !== "string") return fault(field, `must be a ${kind.name}`)
  const parsed = kind.parse(text)
  return parsed.kind === "id" ? parsed.id : fault(field, idRefusalWords(parsed.refusal))
}

const words = (text: unknown, field: string, fault: Fault): string => (typeof text === "string" && text.trim() !== "" ? text : fault(field, "must say something"))

const oneLine = (text: unknown, field: string, fault: Fault): string => {
  const said = words(text, field, fault)
  return /[\r\n]/.test(said) ? fault(field, "must be one line") : said.trim()
}

const skillFile = (name: string, description: string, body: string): string => `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}`

const fn = <F>(value: F, field: string, fault: Fault): F => (typeof value === "function" ? value : fault(field, "must be a function"))

const often = (every: unknown, field: string, fault: Fault): number =>
  typeof every === "number" && Number.isInteger(every) && every > 0 ? every : fault(field, "must be a whole number of milliseconds above 0")

const listed = <T>(value: unknown, field: string, fault: Fault): readonly T[] => (Array.isArray(value) ? value : fault(field, "must be a list"))

const once = (ids: readonly string[], field: string, fault: Fault): void => {
  const twice = ids.find((id, index) => ids.indexOf(id) !== index)
  if (twice !== undefined) fault(field, `names ${twice} twice`)
}

const isUnder = (owner: string, id: string): boolean => id === owner || id.startsWith(`${owner}.`)

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    Object.values(value).forEach(deepFreeze)
  }
  return value
}

const settingsOf = (owner: string, settings: unknown, fault: Fault): readonly SettingDecl[] =>
  listed<SettingDeclaration>(settings, "settings", fault).map((setting, index) => {
    const field = `settings[${index}]`
    const id = spelledAs(SettingId, setting.id, `${field}.id`, fault)
    if (!isUnder(owner, id)) fault(`${field}.id`, `${id} is not declared under ${owner}: name it ${owner} or ${owner}.<name>`)
    if (!canWrite(setting.control, setting.default)) fault(`${field}.default`, `cannot be written by its own ${setting.control.kind} field`)
    const refuses = fn(setting.refuses, `${field}.refuses`, fault)
    const refusal = refuses(setting.default)
    if (refusal !== null) fault(`${field}.default`, `is refused by its own refuses: ${refusal}`)
    return { id, label: words(setting.label, `${field}.label`, fault), default: structuredClone(setting.default), control: structuredClone(setting.control), refuses }
  })

const secretsOf = (owner: string, secrets: unknown, fault: Fault): readonly SecretDecl[] =>
  listed<SecretDeclaration>(secrets, "secrets", fault).map((secret, index) => {
    const field = `secrets[${index}]`
    const id = spelledAs(SettingId, secret.id, `${field}.id`, fault)
    if (!isUnder(owner, id)) fault(`${field}.id`, `${id} is not declared under ${owner}: name it ${owner} or ${owner}.<name>`)
    return { id, label: words(secret.label, `${field}.label`, fault) }
  })

const ownedBy = (owner: string, declaration: { readonly settings: unknown; readonly secrets: unknown }, fault: Fault): { readonly settings: readonly SettingDecl[]; readonly secrets: readonly SecretDecl[] } => {
  const settings = settingsOf(owner, declaration.settings, fault)
  const secrets = secretsOf(owner, declaration.secrets, fault)
  once([...settings, ...secrets].map((setting) => setting.id), "settings and secrets", fault)
  return { settings, secrets }
}

const declared = <T>(what: string, id: unknown, build: (fault: Fault) => T): T => {
  const fault = faultFor(what, typeof id === "string" ? id : String(id))
  try {
    return deepFreeze(build(fault))
  } catch (error) {
    if (error instanceof Faulty) throw new Error(error.message)
    throw error
  }
}

const declaredTool = <Schema extends ToolInputSchema>(name: string, tool: ToolDeclaration<Schema>, fault: Fault): Tool<Schema> => {
  const field = `tools.${name}`
  spelledAs(ToolName, name, field, fault)
  try {
    validateInputSchema(tool.input)
  } catch (error) {
    if (error instanceof InputShapeRefused) fault(`${field}.input`, error.message)
    throw error
  }
  if (typeof tool.onlyReads !== "boolean") fault(`${field}.onlyReads`, "must be true or false")
  return { says: words(tool.says, `${field}.says`, fault), input: structuredClone(tool.input), onlyReads: tool.onlyReads, call: fn(tool.call, `${field}.call`, fault) }
}

export const defineToolkit = <const A extends ToolInputs, const Ls extends readonly unknown[], const Ss extends readonly unknown[]>(declaration: ToolkitDeclaration<A, Ls, Ss>): Toolkit<A> =>
  declared("toolkit", declaration.id, (fault) => {
    const id = spelledAs(ToolkitId, declaration.id, "id", fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    if ("actions" in declaration) fault("actions", "is named tools now: a toolkit holds tools, and each is what an agent calls")
    const names = Object.keys(declaration.tools)
    if (names.length === 0) fault("tools", "must hold at least one tool")
    const tools = Object.fromEntries(names.map((name) => [name, declaredTool(name, declaration.tools[name as keyof A], fault)]))
    const listens = listensOf(declaration.listens, fault)
    const publishes = publishesOf(declaration.publishes, fault)
    const base = typeof declaration.base === "boolean" ? declaration.base : fault("base", "must be true, for a toolkit every role holds, or false, for one a role picks")
    const supervises = supervisingOf(declaration.supervises, fault)
    return { id, settings, secrets, tools: tools as Toolkit<A>["tools"], listens, publishes, base, supervises, ended: fn(declaration.ended, "ended", fault) }
  })

const listensOf = (declared: readonly unknown[], fault: Fault): readonly Listener[] => {
  const listens = listed<ListenerDeclaration<unknown>>(declared, "listens", fault).map((listener, index): Listener => {
    const field = `listens[${index}]`
    return {
      id: spelledAs(ListenerId, listener.id, `${field}.id`, fault),
      every: often(listener.every, `${field}.every`, fault),
      when: fn(listener.when, `${field}.when`, fault),
      then: fn(listener.then, `${field}.then`, fault),
    }
  })
  once(listens.map((listener) => listener.id), "listens", fault)
  return listens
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

const templateOf = (template: unknown, fault: Fault): StarterBoardName =>
  isStarterBoardName(template) ? template : fault("template", `${JSON.stringify(template)} names no starter board: name one of ${STARTER_BOARD_NAMES.join(", ")}`)

const worksInOf = (worksIn: unknown, settings: readonly SettingDecl[], fault: Fault): WorksIn => {
  const declared = worksIn as { readonly kind?: unknown; readonly repository?: unknown } | null | undefined
  if (declared?.kind === "folder") return { kind: "folder" }
  if (declared?.kind !== "worktree") return fault("worksIn", 'must be { kind: "folder" } or { kind: "worktree", repository }')
  const own = settings.find((setting) => setting.id === declared.repository && setting.control.kind === "text")
  if (own === undefined) return fault("worksIn.repository", `${String(declared.repository)} is none of the role's own text settings: declare it in settings with a text control`)
  return { kind: "worktree", repository: own.id }
}

const SUPERVISING_IS_A_TOOLKITS = "is a toolkit's to declare, never a role's: a toolkit says what it supervises in its own supervises, and every role holds it"

export const defineRole = <const Ls extends readonly unknown[]>(declaration: RoleDeclaration<Ls>): Role =>
  declared("role", declaration.id, (fault) => {
    const id = spelledAs(RoleId, declaration.id, "id", fault)
    if ("supervises" in declaration) fault("supervises", SUPERVISING_IS_A_TOOLKITS)
    if ("supervisedBy" in declaration) fault("supervisedBy", SUPERVISING_IS_A_TOOLKITS)
    const tools = listed<string>(declaration.tools, "tools", fault).map((tool, index) => spelledAs(CallName, tool, `tools[${index}]`, fault))
    once(tools, "tools", fault)
    const skills = listed<SkillDeclaration>(declaration.skills, "skills", fault).map((skill, index) => {
      const name = spelledAs(SkillName, skill.name, `skills[${index}].name`, fault)
      return { name, body: skillFile(name, oneLine(skill.description, `skills[${index}].description`, fault), words(skill.body, `skills[${index}].body`, fault)) }
    })
    once(skills.map((skill) => skill.name), "skills", fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    const helpers = listed<string>(declaration.helpers, "helpers", fault).map((helper, index) => spelledAs(RoleId, helper, `helpers[${index}]`, fault))
    once(helpers, "helpers", fault)
    return {
      id,
      tools,
      listens: listensOf(declaration.listens, fault),
      skills,
      settings,
      secrets,
      template: templateOf(declaration.template, fault),
      helpers,
      worksIn: worksInOf(declaration.worksIn, settings, fault),
    }
  })
