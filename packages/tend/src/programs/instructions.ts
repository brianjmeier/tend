import { TEND_PAGES_SKILL, TEND_PAGES_SKILL_NAME, TEND_SKILL_NAME } from "../agent-guidance"
import { speakably } from "../refusals"
import { skillNameOf, validSkill, type Skills } from "../skills"

/** The required Tend skills, Tend's in the program's code mode dialect, plus an
 *  optional authored program skill. */
export const skillsOf = (program: string, selection: unknown, tendSkill: string): Skills => {
  const skills: Record<string, string> = { [TEND_SKILL_NAME]: tendSkill, [TEND_PAGES_SKILL_NAME]: TEND_PAGES_SKILL }
  if (selection === undefined || selection === false) return Object.freeze(skills)
  const selected = typeof selection === "object" && selection !== null && Object.keys(selection).every((key) => key === "source")
    ? (selection as { source?: unknown }).source : undefined
  const source = typeof selected === "string" && selected.trim() !== "" && skillNameOf(selected) === undefined
    ? `---\nname: authored-guidance\ndescription: The author's standing instructions for this program. Read before your first reply.\n---\n\n${selected}`
    : selected
  const name = typeof source === "string" ? skillNameOf(source) : undefined
  if (name === undefined || Object.hasOwn(skills, name)) {
    speakably(`${program}(...) guidance needs a SKILL.md source with name and description frontmatter, named other than "${TEND_SKILL_NAME}" or "${TEND_PAGES_SKILL_NAME}" — or false.`)
  }
  skills[name!] = validSkill(name!, source as string)
  return Object.freeze(skills)
}
