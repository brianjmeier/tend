/**
 * `sessions.programs` read hostile (C8): the renderer's provider menu reads
 * every row through this decoder, so a malformed answer is refused whole,
 * never cast into a menu that says one thing and does another.
 */

import { expect, test } from "bun:test"

import { decodeConversationProgramsAnswer } from "./conversation-wire"

const refuse = (message: string): never => {
  throw new Error(message)
}
const decode = (value: unknown) => decodeConversationProgramsAnswer(value, "programs", refuse)

test("every state reads with its row exactly", () => {
  const answer = {
    currentProgram: "pi",
    programs: [
      { id: "pi", label: "Pi", state: "installed", available: true },
      { id: "claude-code", label: "Claude Code", state: "ready", available: true },
      { id: "codex", label: "Codex", state: "signed-out", available: false, reason: "Codex is not signed in: run `codex login` in a terminal." },
      { id: "opencode", label: "OpenCode", state: "missing", available: false, reason: 'OpenCode is not installed: "opencode" is not on the launch PATH.' },
      { id: "custom", label: "Custom", state: "unavailable", available: false, reason: "no command today" },
    ],
  }
  expect(decode(answer)).toEqual(answer as never)
})

test("a stranger state, a stranger key, or an availability that disagrees with its state is refused", () => {
  const row = { id: "pi", label: "Pi", state: "installed", available: true }
  expect(() => decode({ currentProgram: "pi", programs: [{ ...row, state: "maybe" }] })).toThrow("programs.programs[0].state")
  expect(() => decode({ currentProgram: "pi", programs: [{ ...row, extra: 1 }] })).toThrow("programs.programs[0]")
  expect(() => decode({ currentProgram: "pi", programs: [{ ...row, state: "signed-out" }] })).toThrow('must agree with its state "signed-out"')
  expect(() => decode({ currentProgram: "pi", programs: [{ ...row, available: false }] })).toThrow('must agree with its state "installed"')
  expect(() => decode({ currentProgram: "pi", programs: [{ id: "pi", label: "Pi", available: true }] })).toThrow("programs.programs[0]")
  expect(() => decode({ currentProgram: "pi", programs: "pi" })).toThrow("programs.programs must be an array")
})

test("an authored program's row carries its own mark, path data only", () => {
  const row = { id: "house", label: "House Agent", icon: "M4 4h16v16H4z", state: "installed", available: true }
  expect(decode({ currentProgram: "house", programs: [row] })).toEqual({ currentProgram: "house", programs: [row] } as never)
  expect(() => decode({ currentProgram: "house", programs: [{ ...row, icon: "<svg/>" }] })).toThrow("programs.programs[0].icon")
})

test("a row carries the efforts its program accepts, non-empty words only", () => {
  const row = { id: "codex", label: "Codex", state: "ready", available: true, efforts: ["low", "high"] }
  expect(decode({ currentProgram: "codex", programs: [row] }).programs[0]!.efforts).toEqual(["low", "high"])
  expect(() => decode({ currentProgram: "codex", programs: [{ ...row, efforts: "high" }] })).toThrow("programs.programs[0].efforts must be an array")
  expect(() => decode({ currentProgram: "codex", programs: [{ ...row, efforts: [""] }] })).toThrow("programs.programs[0].efforts[0]")
})
