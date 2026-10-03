/**
 * Skills — the one way an agent is given standing instructions. A skill is
 * a `SKILL.md`: Markdown whose frontmatter names it and says when to use
 * it. A program declares the skills every conversation on it carries
 * (`AgentProgram.skills`); a spawn may add the conversation's own. Tend
 * lays them out the same way for every program and each program's adapter
 * alone says how that program reads them.
 */

import { speakably } from "./refusals"

/** Skills by name, each its `SKILL.md` source. */
export type Skills = Readonly<Record<string, string>>

/** The skills a launch carries: `root` holds each as
 *  `skills/<name>/SKILL.md` — the Agent Skills layout, and a plugin root as
 *  it stands. */
export type LaunchSkills = {
  readonly root: string
  readonly names: readonly string[]
}

const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
const SKILL_DIGEST = /^[a-f0-9]{64}$/
const SKILL_MAX_BYTES = 128 * 1024
export const SKILLS_AT_MOST = 32
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

/** The new durable shape. Arrays of names are only earlier records to migrate. */
export type SkillManifest = Readonly<Record<string, string>>
export type StoredSkills = SkillManifest | readonly string[]

const validName = (name: unknown): name is string => typeof name === "string" && SKILL_NAME.test(name)

export const validSkillNames = (value: unknown): readonly string[] => {
  if (!Array.isArray(value)) speakably("Skills must be an array of names.")
  if (value.length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  const seen = new Set<string>()
  for (const [index, name] of value.entries()) {
    if (!validName(name)) speakably(`Skill name at [${String(index)}] is not a lowercase slug.`)
    if (seen.has(name)) speakably(`The skill "${name}" is named twice.`)
    seen.add(name)
  }
  return [...seen]
}

export const validSkillManifest = (value: unknown): SkillManifest => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) speakably("Skills must be a digest manifest.")
  const entries = Object.entries(value)
  if (entries.length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  for (const [name, digest] of entries) {
    if (!validName(name)) speakably(`The skill "${name}" is not a lowercase slug.`)
    if (typeof digest !== "string" || !SKILL_DIGEST.test(digest)) speakably(`The skill "${name}" needs a SHA-256 digest.`)
  }
  return Object.freeze(Object.fromEntries(entries))
}

export const validStoredSkills = (value: unknown): StoredSkills =>
  Array.isArray(value) ? validSkillNames(value) : validSkillManifest(value)

export const combinedSkillNames = (program: StoredSkills, conversation: StoredSkills): readonly string[] => {
  const names = [...(Array.isArray(program) ? validSkillNames(program) : Object.keys(validSkillManifest(program))),
    ...(Array.isArray(conversation) ? validSkillNames(conversation) : Object.keys(validSkillManifest(conversation)))]
  if (names.length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  if (new Set(names).size !== names.length) speakably("A conversation's skills may not take the program's own names.")
  return names
}

const frontmatterValue = (frontmatter: string, key: string): string | undefined => {
  const matches = [...frontmatter.matchAll(new RegExp(`^${key}:[ \\t]*([^\\r\\n]*)\\r?$`, "gm"))]
  return matches.length === 1 ? matches[0]![1]!.trim() : undefined
}

/** The name a `SKILL.md` gives itself in its frontmatter, if any. */
export const skillNameOf = (source: string): string | undefined => {
  const frontmatter = FRONTMATTER.exec(source)?.[1]
  return frontmatter === undefined ? undefined : frontmatterValue(frontmatter, "name")
}

/** One skill, refused in words unless it is a `SKILL.md` whose frontmatter
 *  carries its own name and a description. */
export const validSkill = (name: string, source: string): string => {
  if (!validName(name)) speakably(`A skill's name is lowercase letters, digits and dashes — got ${JSON.stringify(name)}.`)
  if (typeof source !== "string") speakably(`The skill "${name}" needs a Markdown source.`)
  if (new TextEncoder().encode(source).byteLength > SKILL_MAX_BYTES) speakably(`The skill "${name}" is over 128 KiB.`)
  const frontmatter = FRONTMATTER.exec(source)?.[1]
  if (frontmatter === undefined) speakably(`The skill "${name}" needs name and description frontmatter.`)
  if (frontmatterValue(frontmatter!, "name") !== name) speakably(`The skill "${name}" names itself differently in its frontmatter.`)
  if ((frontmatterValue(frontmatter!, "description") ?? "") === "") speakably(`The skill "${name}" needs a description in its frontmatter.`)
  return source
}

/** A set of skills, each valid, at most `SKILLS_AT_MOST`. */
export const validSkills = (skills: Skills): Skills => {
  if (typeof skills !== "object" || skills === null || Array.isArray(skills)) speakably("Skills are a map from each skill's name to its SKILL.md source.")
  const entries = Object.entries(skills)
  if (entries.length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  return Object.freeze(Object.fromEntries(entries.map(([name, source]) => [name, validSkill(name, source)])))
}

/** Each skill's own folder under a launch's skills root. */
export const skillFoldersOf = (skills: LaunchSkills | undefined): readonly string[] =>
  skills === undefined ? [] : skills.names.map((name) => `${skillsFolderOf(skills)}/${name}`)

/** The folder of skill folders, for a program that reads skills from one. */
export const skillsFolderOf = (skills: LaunchSkills): string => `${skills.root}/skills`

/** A program carrying more skills beside its own — any program; how it
 *  reads them stays its adapter's. */
export const withSkills = <P extends { readonly skills?: Skills }>(program: P, skills: Skills): P =>
  Object.freeze({ ...program, skills: validSkills({ ...program.skills, ...skills }) })
