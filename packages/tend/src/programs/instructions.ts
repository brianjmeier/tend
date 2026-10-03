import { TEND_BOARD_SKILL_NAME } from "../agent-guidance"
import { TEND_CLI_BOARD_SKILL, TEND_CLI_SKILL, TEND_CLI_SKILL_NAME } from "../cli-guidance"
import { speakably } from "../refusals"
import { skillNameOf, validSkill, type Skills } from "../skills"

/** What a program's `guidance` option names: the pairing skill it carries
 *  by default (`fallback`), a replacement skill, or none (`false`). Tend's
 *  own skills keep their names. */
export const pairingSkillsOf = (program: string, selection: unknown, fallback: Skills): Skills => {
  if (selection === undefined) return fallback
  if (selection === false) return {}
  const source = typeof selection === "object" && selection !== null && Object.keys(selection).every((key) => key === "source")
    ? (selection as { source?: unknown }).source : undefined
  const name = typeof source === "string" ? skillNameOf(source) : undefined
  if (name === undefined || name === TEND_BOARD_SKILL_NAME || name === TEND_CLI_SKILL_NAME) {
    speakably(`${program}(...) guidance needs a SKILL.md source with name and description frontmatter, named other than Tend's own skills — or false.`)
  }
  return { [name!]: validSkill(name!, source as string) }
}

/** Earlier CLI callers supplied plain Markdown. Normalize that source into
 *  the same skill map, without keeping a second delivery mechanism. */
const cliSelectionOf = (selection: unknown): unknown => {
  if (typeof selection !== "object" || selection === null || Object.keys(selection).some((key) => key !== "source")) return selection
  const source = (selection as { source?: unknown }).source
  if (typeof source !== "string" || source.trim() === "" || skillNameOf(source) !== undefined) return selection
  return { source: `---\nname: authored-guidance\ndescription: The author's standing instructions for this program. Read before your first reply.\n---\n\n${source}` }
}

/** The skills a CLI program carries: how Tend is reached from a shell, the
 *  board practices read through it, and the pairing preferences named. */
export const cliSkillsOf = (program: string, selection: unknown): Skills => ({
  [TEND_CLI_SKILL_NAME]: TEND_CLI_SKILL,
  [TEND_BOARD_SKILL_NAME]: TEND_CLI_BOARD_SKILL,
  ...pairingSkillsOf(program, cliSelectionOf(selection), {}),
})
