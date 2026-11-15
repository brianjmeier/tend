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
import { InputShapeRefused, validateInputSchema, type ActionInputSchema, type InferActionInput } from "./action-schema"
import type { Outcome } from "./answers"
import { ActionName, CallName, ListenerId, PublishedName, ToolId } from "./ids"
import type { GatedCall, Ruling } from "./ports"
import type { Tend } from "./tend"

export type SettingDecl = { readonly id: SettingId; readonly label: string; readonly default: Json; readonly control: Control }

export type SecretDecl = { readonly id: SettingId; readonly label: string }

export type Action<Schema extends ActionInputSchema = ActionInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferActionInput<Schema>): Promise<Answer>
}

export type Actions = { readonly [name: string]: ActionInputSchema }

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

export type Published = {
  readonly name: PublishedName
  readonly shape: Shape
  readonly every: number
  read(tend: Tend): Promise<Json>
}

export type Tool<A extends Actions = Actions> = {
  readonly id: ToolId
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly actions: { readonly [Name in keyof A]: Action<A[Name]> }
  readonly listens: readonly Listener[]
  readonly publishes: readonly Published[]
  ended(tend: Tend, tendy: TendyId): Promise<void>
}

export type WorksIn = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: SettingId }

export type WorksInDeclaration = { readonly kind: "folder" } | { readonly kind: "worktree"; readonly repository: string }

export type Role = {
  readonly id: RoleId
  readonly tools: readonly CallName[]
  readonly listens: readonly Listener[]
  readonly supervises: readonly Supervisor[]
  readonly skills: readonly Skill[]
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly template: StarterBoardName
  readonly helpers: readonly RoleId[]
  readonly supervisedBy: readonly RoleId[]
  readonly worksIn: WorksIn
}

export type SettingDeclaration = { readonly id: string; readonly label: string; readonly default: Json; readonly control: Control }

export type SecretDeclaration = { readonly id: string; readonly label: string }

export type ActionDeclaration<Schema extends ActionInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferActionInput<Schema>) => Promise<Answer>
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

type Supervising<Ss extends readonly unknown[]> = { readonly [K in keyof Ss]: SupervisorDeclaration<Ss[K]> }

export type ToolDeclaration<A extends Actions, Ls extends readonly unknown[] = readonly unknown[]> = {
  readonly id: string
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly actions: { readonly [Name in keyof A]: ActionDeclaration<A[Name]> }
  readonly listens: Listening<Ls>
  readonly publishes: { readonly [name: string]: PublishDeclaration }
  readonly ended: (tend: Tend, tendy: TendyId) => Promise<void>
}

export type SkillDeclaration = { readonly name: string; readonly description: string; readonly body: string }

export type RoleDeclaration<Ls extends readonly unknown[] = readonly unknown[], Ss extends readonly unknown[] = readonly unknown[]> = {
  readonly id: string
  readonly tools: readonly string[]
  readonly listens: Listening<Ls>
  readonly supervises: Supervising<Ss>
  readonly skills: readonly SkillDeclaration[]
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly template: string
  readonly helpers: readonly string[]
  readonly supervisedBy: readonly string[]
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
    return { id, label: words(setting.label, `${field}.label`, fault), default: structuredClone(setting.default), control: structuredClone(setting.control) }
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

const actionOf = <Schema extends ActionInputSchema>(name: string, action: ActionDeclaration<Schema>, fault: Fault): Action<Schema> => {
  const field = `actions.${name}`
  spelledAs(ActionName, name, field, fault)
  try {
    validateInputSchema(action.input)
  } catch (error) {
    if (error instanceof InputShapeRefused) fault(`${field}.input`, error.message)
    throw error
  }
  if (typeof action.onlyReads !== "boolean") fault(`${field}.onlyReads`, "must be true or false")
  return { says: words(action.says, `${field}.says`, fault), input: structuredClone(action.input), onlyReads: action.onlyReads, call: fn(action.call, `${field}.call`, fault) }
}

export const defineTool = <const A extends Actions, const Ls extends readonly unknown[]>(declaration: ToolDeclaration<A, Ls>): Tool<A> =>
  declared("tool", declaration.id, (fault) => {
    const id = spelledAs(ToolId, declaration.id, "id", fault)
    const { settings, secrets } = ownedBy(id, declaration, fault)
    const names = Object.keys(declaration.actions)
    if (names.length === 0) fault("actions", "must hold at least one action")
    const actions = Object.fromEntries(names.map((name) => [name, actionOf(name, declaration.actions[name as keyof A], fault)]))
    const listens = listensOf(declaration.listens, fault)
    const publishes = publishesOf(declaration.publishes, fault)
    return { id, settings, secrets, actions: actions as Tool<A>["actions"], listens, publishes, ended: fn(declaration.ended, "ended", fault) }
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

const supervisesOf = (declared: readonly unknown[], fault: Fault): readonly Supervisor[] => {
  const supervises = listed<SupervisorDeclaration<unknown>>(declared, "supervises", fault).map((supervisor, index): Supervisor => {
    const field = `supervises[${index}]`
    return {
      id: spelledAs(ListenerId, supervisor.id, `${field}.id`, fault),
      when: fn(supervisor.when, `${field}.when`, fault),
      then: fn(supervisor.then, `${field}.then`, fault),
    }
  })
  once(supervises.map((supervisor) => supervisor.id), "supervises", fault)
  return supervises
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

export const defineRole = <const Ls extends readonly unknown[], const Ss extends readonly unknown[]>(declaration: RoleDeclaration<Ls, Ss>): Role =>
  declared("role", declaration.id, (fault) => {
    const id = spelledAs(RoleId, declaration.id, "id", fault)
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
    const supervisedBy = listed<string>(declaration.supervisedBy, "supervisedBy", fault).map((supervisor, index) => spelledAs(RoleId, supervisor, `supervisedBy[${index}]`, fault))
    once(supervisedBy, "supervisedBy", fault)
    return {
      id,
      tools,
      listens: listensOf(declaration.listens, fault),
      supervises: supervisesOf(declaration.supervises, fault),
      skills,
      settings,
      secrets,
      template: templateOf(declaration.template, fault),
      helpers,
      supervisedBy,
      worksIn: worksInOf(declaration.worksIn, settings, fault),
    }
  })
