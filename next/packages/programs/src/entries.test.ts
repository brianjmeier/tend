import { describe, expect, test } from "bun:test"

import { ProgramName, type Json } from "../../protocol/src/index"
import { parseMachineId, type MachineId } from "../../world/src/index"
import { chosenEntry, entriesIn, KINDS, programsRefusal, readPrograms, takesPasses, type ProgramEntry } from "./entries"

const machine = (name: string): MachineId => parseMachineId(name) as MachineId

const LOCAL = machine("local")
const DEVBOX = machine("devbox")

const claude = { name: "claude", kind: "claude-code", machine: "local", executable: "/opt/claude", on: true }
const pi = { name: "pi", kind: "pi", machine: "devbox", executable: "/usr/bin/pi", on: false, passes: ["--quiet"] }

const codex = { name: "codex", kind: "codex", machine: "local", executable: "/opt/codex/bin/codex", on: true, passes: ["PATH", "HOME", "OPENAI_API_KEY"] }

const opencode = { name: "opencode", kind: "opencode", machine: "local", executable: "/opt/opencode/bin/opencode", on: true, passes: ["PATH", "HOME", "OPENCODE_CONFIG_CONTENT"] }

const { passes: _passes, ...piWithoutPasses } = pi

const { passes: _codexPasses, ...codexWithoutPasses } = codex

const { passes: _opencodePasses, ...opencodeWithoutPasses } = opencode

const read = (value: Json): readonly ProgramEntry[] => {
  const answer = readPrograms(value)
  if (answer.kind === "refused") throw new Error(answer.why)
  return answer.entries
}

const why = (value: Json): string | null => {
  const answer = readPrograms(value)
  return answer.kind === "refused" ? answer.why : null
}

describe("the person's list of programs", () => {
  test("a list of each kind reads as entries of that kind, in the order given; an empty list reads as none", () => {
    expect(read([claude, pi, codex, opencode])).toEqual([
      { kind: "claude-code", name: ProgramName.spelled("claude"), machine: LOCAL, executable: "/opt/claude", on: true },
      { kind: "pi", name: ProgramName.spelled("pi"), machine: DEVBOX, executable: "/usr/bin/pi", on: false, passes: ["--quiet"] },
      { kind: "codex", name: ProgramName.spelled("codex"), machine: LOCAL, executable: "/opt/codex/bin/codex", on: true, passes: ["PATH", "HOME", "OPENAI_API_KEY"] },
      { kind: "opencode", name: ProgramName.spelled("opencode"), machine: LOCAL, executable: "/opt/opencode/bin/opencode", on: true, passes: ["PATH", "HOME", "OPENCODE_CONFIG_CONTENT"] },
    ])
    expect(read([])).toEqual([])
    expect(KINDS).toEqual(["claude-code", "pi", "codex", "opencode"])
    expect([...KINDS, "made-up", ""].map((kind) => [kind, takesPasses(kind)])).toEqual([["claude-code", false], ["pi", true], ["codex", true], ["opencode", true], ["made-up", false], ["", false]])
  })

  test("each refusal names the entry and what is wrong with it", () => {
    expect(why({ programs: [claude] })).toBe("programs is a list of programs, each with its name, kind, machine, executable and on")
    expect(why([claude, "pi"])).toBe("program 2 is not a program: programs is a list of programs, each with its name, kind, machine, executable and on")
    expect(why([{ ...claude, kind: "made-up" }])).toBe('program 1 is of the kind "made-up", and Tend has an adapter for claude-code, pi, codex and opencode only')
    expect(why([{ name: "bare", machine: "local", executable: "/bin/bare", on: true }])).toBe("program 1 is of the kind null, and Tend has an adapter for claude-code, pi, codex and opencode only")
    expect(why([{ ...claude, executable: "claude" }])).toBe("the program claude's executable claude is not an absolute path")
    expect(why([claude, { ...pi, name: "claude" }])).toBe("two programs are named claude: give each its own name")
    expect(why([{ ...claude, machine: "not a machine" }])).toStartWith("program 1 does not read: ")
    expect(why([{ ...claude, machine: "not a machine" }])).toContain("must be a machine's name: letters, digits, dots and dashes, at most 64")
    expect(why([piWithoutPasses])).toStartWith("program 1 does not read: ")
    expect(why([codexWithoutPasses])).toStartWith("program 1 does not read: ")
    expect(why([{ ...codex, passes: "PATH" }])).toStartWith("program 1 does not read: ")
    expect(why([opencodeWithoutPasses])).toStartWith("program 1 does not read: ")
    expect(why([{ ...claude, passes: ["--quiet"] }])).toStartWith("program 1 does not read: ")
    expect(why([{ ...claude, on: "yes" }])).toStartWith("program 1 does not read: ")
  })

  test("a refusal where the setting is typed is the reading's refusal, and a list that reads is refused nothing", () => {
    expect(programsRefusal([claude, { ...pi, name: "claude" }])).toBe("two programs are named claude: give each its own name")
    expect(programsRefusal([claude, pi])).toBeNull()
  })

  test("the entries in a kept value leave out those that do not read and keep the first of two with one name", () => {
    expect(entriesIn([{ ...claude, kind: "made-up" }, pi, { ...claude, executable: "claude" }, claude, { ...claude, executable: "/opt/second" }]).map((entry) => [entry.name, entry.executable])).toEqual([
      ["pi", "/usr/bin/pi"],
      ["claude", "/opt/claude"],
    ])
    expect(entriesIn({ programs: [claude] })).toEqual([])
  })
})

describe("the entry chosen for a machine and a name", () => {
  const entries = read([claude, pi, { ...claude, name: "far-claude", machine: "devbox" }])
  const named = (name: string) => ProgramName.spelled(name)

  test("a listed entry that is on and on this machine is chosen", () => {
    expect(chosenEntry(entries, LOCAL, named("claude"))).toEqual({ kind: "chosen", entry: entries[0]! })
  })

  test("an entry that is off is refused, wherever it is listed", () => {
    expect(chosenEntry(entries, DEVBOX, named("pi"))).toEqual({ kind: "refused", why: "the program pi is turned off: turn it on under Programs in the garden's settings" })
    expect(chosenEntry(entries, LOCAL, named("pi"))).toEqual({ kind: "refused", why: "the program pi is turned off: turn it on under Programs in the garden's settings" })
  })

  test("an entry listed for another machine is elsewhere, naming both machines", () => {
    expect(chosenEntry(entries, LOCAL, named("far-claude"))).toEqual({ kind: "elsewhere", why: "the program far-claude is listed for the machine devbox, not for local, where this Tendy runs" })
    expect(chosenEntry(entries, DEVBOX, named("far-claude")).kind).toBe("chosen")
  })

  test("a name that is not listed is refused, saying where to list it", () => {
    expect(chosenEntry(entries, LOCAL, named("codex"))).toEqual({ kind: "refused", why: "the program codex is not listed: list it under Programs in the garden's settings" })
    expect(chosenEntry([], LOCAL, named("claude")).kind).toBe("refused")
  })
})
