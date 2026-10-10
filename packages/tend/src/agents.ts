
import type { AgentProgram, MachineDeclaration } from "./machines"
import { speakably } from "./refusals"
import { pi } from "./programs/pi"
import { claudeCode } from "./programs/claude-code"
import { codex } from "./programs/codex"
import { opencode } from "./programs/opencode"

export { pi, PI_INSTALL } from "./programs/pi"
export { claudeCode, CLAUDE_CODE_INSTALL } from "./programs/claude-code"
export { codex, CODEX_INSTALL } from "./programs/codex"
export { opencode, OPENCODE_INSTALL } from "./programs/opencode"
export { TEND_SKILL, TEND_SKILL_NAME, TEND_PAGES_SKILL, TEND_PAGES_SKILL_NAME, TEND_PRESENCE, TEND_BOARD_DELTA_HEADER, TEND_BOARD_COMMENTS_HEADER } from "./agent-guidance"
export { TEND_BOARD_SKILL_NAME, TEND_BOARD_SKILL, TEND_PAIRING_SKILL, TEND_CLI_BOARD_SKILL, TEND_CLI_PRESENCE, TEND_CLI_SKILL, TEND_CLI_GUIDANCE, TEND_CLI_PAIRING } from "./agent-guidance"
export { piSessionFileOf, piTransport } from "./pi-transport"
export { claudeCodeTransport, claudeSessionFileOf, claudeProjectSlug, claudeProjectDirOf, PERMISSION_MODES } from "./claude-code-transport"
export { withSkills } from "./skills"
export { APPROVAL_POLICIES, codexRolloutFileOf, codexTransport, REASONING_EFFORTS } from "./codex-transport"
export { opencodeTransport, opencodeResumeOf } from "./opencode-transport"

/** The programs Tend ships, in the order a machine reads them. */
export const SHIPPED_AGENT_CATALOG: readonly AgentProgram[] = Object.freeze([pi(), claudeCode(), codex(), opencode()])

/**
 * The programs a machine offers, shipped first: each entry in `agents`
 * replaces its same-id shipped program in place or appends in authored
 * order, then `agent` does the same against the shipped list. An `agent`
 * naming a program `agents` already declares is refused — a caller that
 * bypassed `local(...)`/`ssh(...)` gets the same refusal here. Configured
 * programs ride through by identity; the returned list is frozen.
 */
export const agentProgramsFor = (
  machine: Pick<MachineDeclaration, "agent" | "agents">,
): readonly AgentProgram[] => {
  const programs: AgentProgram[] = [...SHIPPED_AGENT_CATALOG]
  const customIds = new Set<string>()
  const customAgents = machine.agents === undefined ? [] : machine.agents
  for (const custom of customAgents) {
    if (customIds.has(custom.id)) {
      speakably(`machine.agents names the program "${custom.id}" twice.`)
    }
    customIds.add(custom.id)
    const index = programs.findIndex((program) => program.id === custom.id)
    if (index === -1) {
      programs.push(custom)
    } else {
      programs[index] = custom
    }
  }
  const explicit = machine.agent
  if (explicit !== undefined) {
    if (customIds.has(explicit.id)) {
      speakably(`The machine names the program "${explicit.id}" both as its agent and in agents; declare it once.`)
    }
    const index = programs.findIndex((program) => program.id === explicit.id)
    if (index === -1) {
      programs.push(explicit)
    } else {
      programs[index] = explicit
    }
  }
  return Object.freeze(programs)
}
