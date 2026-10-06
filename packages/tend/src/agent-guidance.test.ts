import { describe, expect, it } from "bun:test"
import { validSkills } from "./skills"
import { TEND_BOARD_SKILL, TEND_CLI_BOARD_SKILL, TEND_CLI_GUIDANCE, TEND_CLI_PAIRING, TEND_CLI_PRESENCE, TEND_CLI_SKILL, TEND_PAIRING_SKILL } from "./agents"

import {
  TEND_BOARD_COMMENTS_HEADER,
  TEND_BOARD_DELTA_HEADER,
  TEND_PRESENCE,
  TEND_SKILL,
  TEND_SKILL_NAME,
} from "./agent-guidance"

describe("Tend agent guidance", () => {
  it("keeps authored legacy imports loadable with MCP-only content", () => {
    for (const [name, source] of Object.entries({ "tend-board": TEND_BOARD_SKILL, "tend-cli": TEND_CLI_SKILL, "tend-pairing": TEND_PAIRING_SKILL })) {
      expect(validSkills({ [name]: source })).toEqual({ [name]: source })
      expect(source).toContain("Tend MCP server")
      expect(source).not.toMatch(/tend call|tend tools|curl|socket|--json|command line/i)
    }
    expect(TEND_CLI_BOARD_SKILL).toBe(TEND_BOARD_SKILL)
    expect(TEND_CLI_PRESENCE).toBe(TEND_PRESENCE)
    for (const source of [TEND_CLI_GUIDANCE, TEND_CLI_PAIRING]) {
      expect(source).toStartWith("# Tend")
      expect(source).not.toContain("---")
      expect(source).toContain("Tend MCP server")
    }
  })
  it("offers one concise MCP-first general skill", () => {
    expect(TEND_SKILL_NAME).toBe("tend")
    expect(TEND_SKILL).toContain("name: tend")
    expect(TEND_SKILL).toContain("Tend MCP server")
    expect(TEND_SKILL).toContain("catalogue")
    expect(TEND_SKILL).toContain("preserve work")
    expect(TEND_SKILL).toContain("Board comments belong to the person")
    expect(TEND_SKILL).not.toMatch(/\bCLI\b|command line|tend call|tend tools|skill named/i)
    expect(TEND_SKILL.length).toBeLessThan(2_500)
  })

  it("keeps presence scoped to Tend's MCP", () => {
    expect(TEND_PRESENCE).toContain("Tend MCP")
    expect(TEND_PRESENCE).toContain("catalogue")
    expect(TEND_PRESENCE).not.toMatch(/CLI|shell|command|skill/i)
  })

  it("retains the board event headers used by message delivery", () => {
    expect(TEND_BOARD_DELTA_HEADER).toBe("[tend board]")
    expect(TEND_BOARD_COMMENTS_HEADER).toBe("[tend board comments]")
  })
})
