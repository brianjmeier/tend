import {
  canWrite,
  idRefusalWords,
  RoleId,
  SettingId,
  SkillName,
  TemplateId,
  type Answer,
  type Control,
  type IdKind,
  type Json,
  type SessionId,
  type Skill,
} from "../../protocol/src/index"
import { InputShapeRefused, validateInputSchema, type ActionInputSchema, type InferActionInput } from "./action-schema"
import type { Outcome } from "./answers"
import type { Tend } from "./tend"
import { ActionName, CallName, RuleId, ToolId } from "./ids"
import { EVENT_KINDS, type Event, type EventKind } from "./work"

export type SettingDecl = { readonly id: SettingId; readonly label: string; readonly default: Json; readonly control: Control }

export type SecretDecl = { readonly id: SettingId; readonly label: string }

export type Action<Schema extends ActionInputSchema = ActionInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  call(tend: Tend, input: InferActionInput<Schema>): Promise<Answer>
}

export type Actions = { readonly [name: string]: ActionInputSchema }

export type Tool<A extends Actions = Actions> = {
  readonly id: ToolId
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly actions: { readonly [Name in keyof A]: Action<A[Name]> }
  ended(tend: Tend, session: SessionId): Promise<void>
}

export type Rule = {
  readonly id: RuleId
  readonly says: string
  readonly wakesOn: readonly EventKind[]
  run(tend: Tend, event: Event): Promise<Outcome>
}

export type Runs = "program" | "code"

export type Role = {
  readonly id: RoleId
  readonly runs: Runs
  readonly tools: readonly CallName[]
  readonly rules: readonly Rule[]
  readonly skills: readonly Skill[]
  readonly settings: readonly SettingDecl[]
  readonly secrets: readonly SecretDecl[]
  readonly template: TemplateId
  readonly helpers: readonly RoleId[]
}

export type SettingDeclaration = { readonly id: string; readonly label: string; readonly default: Json; readonly control: Control }

export type SecretDeclaration = { readonly id: string; readonly label: string }

export type ActionDeclaration<Schema extends ActionInputSchema> = {
  readonly says: string
  readonly input: Schema
  readonly onlyReads: boolean
  readonly call: (tend: Tend, input: InferActionInput<Schema>) => Promise<Answer>
}

export type ToolDeclaration<A extends Actions> = {
  readonly id: string
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly actions: { readonly [Name in keyof A]: ActionDeclaration<A[Name]> }
  readonly ended: (tend: Tend, session: SessionId) => Promise<void>
}

export type RuleDeclaration = {
  readonly id: string
  readonly says: string
  readonly wakesOn: readonly EventKind[]
  readonly run: (tend: Tend, event: Event) => Promise<Outcome>
}

export type SkillDeclaration = { readonly name: string; readonly body: string }

export type RoleDeclaration = {
  readonly id: string
  readonly runs: Runs
  readonly tools: readonly string[]
  readonly rules: readonly RuleDeclaration[]
  readonly skills: readonly SkillDeclaration[]
  readonly settings: readonly SettingDeclaration[]
  readonly secrets: readonly SecretDeclaration[]
  readonly template: string
  readonly helpers: readonly string[]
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

const fn = <F>(value: F, field: string, fault: Fault): F => (typeof value === "function" ? value : fault(field, "must be a function"))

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

export const defineTool = <const A extends Actions>(declaration: ToolDeclaration<A>): Tool<A> =>
  declared("tool", declaration.id, (fault) => {
    const id = spelledAs(ToolId, declaration.id, "id", fault)
    const settings = settingsOf(id, declaration.settings, fault)
    const secrets = secretsOf(id, declaration.secrets, fault)
    once([...settings, ...secrets].map((setting) => setting.id), "settings and secrets", fault)
    const names = Object.keys(declaration.actions)
    if (names.length === 0) fault("actions", "must hold at least one action")
    const actions = Object.fromEntries(names.map((name) => [name, actionOf(name, declaration.actions[name as keyof A], fault)]))
    return { id, settings, secrets, actions: actions as Tool<A>["actions"], ended: fn(declaration.ended, "ended", fault) }
  })

const ruleOf = (rule: RuleDeclaration, index: number, fault: Fault): Rule => {
  const field = `rules[${index}]`
  const id = spelledAs(RuleId, rule.id, `${field}.id`, fault)
  const wakesOn = listed<EventKind>(rule.wakesOn, `${field}.wakesOn`, fault)
  if (wakesOn.length === 0) fault(`${field}.wakesOn`, `wakes ${id} on nothing: name at least one of ${EVENT_KINDS.join(", ")}`)
  const unknown = wakesOn.find((kind) => !EVENT_KINDS.includes(kind))
  if (unknown !== undefined) fault(`${field}.wakesOn`, `names ${String(unknown)}, which is none of ${EVENT_KINDS.join(", ")}`)
  once(wakesOn, `${field}.wakesOn`, fault)
  return { id, says: words(rule.says, `${field}.says`, fault), wakesOn: [...wakesOn], run: fn(rule.run, `${field}.run`, fault) }
}

export const defineRole = (declaration: RoleDeclaration): Role =>
  declared("role", declaration.id, (fault) => {
    const id = spelledAs(RoleId, declaration.id, "id", fault)
    if (declaration.runs !== "program" && declaration.runs !== "code") fault("runs", `must be "program" or "code"`)
    const tools = listed<string>(declaration.tools, "tools", fault).map((tool, index) => spelledAs(CallName, tool, `tools[${index}]`, fault))
    once(tools, "tools", fault)
    const rules = listed<RuleDeclaration>(declaration.rules, "rules", fault).map((rule, index) => ruleOf(rule, index, fault))
    once(rules.map((rule) => rule.id), "rules", fault)
    const skills = listed<SkillDeclaration>(declaration.skills, "skills", fault).map((skill, index) => ({
      name: spelledAs(SkillName, skill.name, `skills[${index}].name`, fault),
      body: words(skill.body, `skills[${index}].body`, fault),
    }))
    once(skills.map((skill) => skill.name), "skills", fault)
    const settings = settingsOf(id, declaration.settings, fault)
    const secrets = secretsOf(id, declaration.secrets, fault)
    once([...settings, ...secrets].map((setting) => setting.id), "settings and secrets", fault)
    const helpers = listed<string>(declaration.helpers, "helpers", fault).map((helper, index) => spelledAs(RoleId, helper, `helpers[${index}]`, fault))
    once(helpers, "helpers", fault)
    return {
      id,
      runs: declaration.runs,
      tools,
      rules,
      skills,
      settings,
      secrets,
      template: spelledAs(TemplateId, declaration.template, "template", fault),
      helpers,
    }
  })
