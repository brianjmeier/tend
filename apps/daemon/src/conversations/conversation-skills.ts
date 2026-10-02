import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { speakably } from "../../../../packages/protocol/src/errors"
import type { ConversationSkill, LaunchSkills } from "../../../../packages/tend/src/index"

/** A conversation's skills live in its state directory, laid out as
 *  `tend-skills/skills/<name>/SKILL.md`; the record keeps their names. */
const SKILLS_FOLDER = "tend-skills"
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
const SKILL_MAX_BYTES = 128 * 1024
const SKILLS_AT_MOST = 16
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

const frontmatterValue = (frontmatter: string, key: string): string | undefined =>
  new RegExp(`^${key}:[ \\t]*(.+)$`, "m").exec(frontmatter)?.[1]?.trim()

/** The skills a spawn names, refused in words unless each is a `SKILL.md`
 *  whose frontmatter carries its own name and a description. */
export const validConversationSkills = (skills: readonly ConversationSkill[]): readonly ConversationSkill[] => {
  if (skills.length > SKILLS_AT_MOST) speakably(`A conversation carries at most ${String(SKILLS_AT_MOST)} skills.`)
  const names = new Set<string>()
  for (const skill of skills) {
    if (!SKILL_NAME.test(skill.name)) speakably(`A skill's name is lowercase letters, digits and dashes — got ${JSON.stringify(skill.name)}.`)
    if (names.has(skill.name)) speakably(`The skill "${skill.name}" is named twice.`)
    names.add(skill.name)
    if (Buffer.byteLength(skill.source, "utf8") > SKILL_MAX_BYTES) speakably(`The skill "${skill.name}" is over 128 KiB.`)
    const frontmatter = FRONTMATTER.exec(skill.source)?.[1]
    if (frontmatter === undefined) speakably(`The skill "${skill.name}" needs name and description frontmatter.`)
    if (frontmatterValue(frontmatter!, "name") !== skill.name) speakably(`The skill "${skill.name}" names itself differently in its frontmatter.`)
    if ((frontmatterValue(frontmatter!, "description") ?? "") === "") speakably(`The skill "${skill.name}" needs a description in its frontmatter.`)
  }
  return skills
}

/** The skills a launch hands its program, or none when it carries none. */
export const launchSkillsOf = (stateDir: string, names: readonly string[] | undefined): LaunchSkills | undefined =>
  names === undefined || names.length === 0 ? undefined : { root: join(stateDir, SKILLS_FOLDER), names }

/** Writes a new conversation's skills into its state directory. */
export const writeConversationSkills = async (stateDir: string, skills: readonly ConversationSkill[]): Promise<void> => {
  for (const skill of skills) {
    const folder = join(stateDir, SKILLS_FOLDER, "skills", skill.name)
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(join(folder, "SKILL.md"), skill.source, { mode: 0o600 })
  }
}

/** Carries a conversation's skills into the state directory a switch or a
 *  fork launches from. */
export const copyConversationSkills = async (fromStateDir: string, toStateDir: string, names: readonly string[] | undefined): Promise<void> => {
  if (names === undefined || names.length === 0) return
  await cp(join(fromStateDir, SKILLS_FOLDER), join(toStateDir, SKILLS_FOLDER), { recursive: true, errorOnExist: false, force: true })
}

/** A conversation's skills as written, for a fork that starts with them. */
export const readConversationSkills = async (stateDir: string, names: readonly string[] | undefined): Promise<readonly ConversationSkill[]> => {
  const skills: ConversationSkill[] = []
  for (const name of names ?? []) skills.push({ name, source: await readFile(join(stateDir, SKILLS_FOLDER, "skills", name, "SKILL.md"), "utf8") })
  return skills
}
