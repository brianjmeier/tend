import { describe, expect, test } from "bun:test"

import { ProgramName } from "../../protocol/src/index"
import { FAKE_START, fakeWorld, memFiles } from "../../world/src/fake"
import { localMachine } from "../../world/src/index"
import { ADAPTERS, programsFound } from "./adapters"
import { KINDS } from "./entries"

const PROGRAM = new TextEncoder().encode("#!/bin/sh\n")

describe("the accounts each adapter's program takes", () => {
  test("Claude Code and Codex take an account home under their own folder variable, Pi a key tag, and OpenCode none", () => {
    expect(KINDS.map((kind) => {
      const takes = ADAPTERS[kind].takes
      return [kind, takes.kind === "home" ? takes.home.variable : takes.kind]
    })).toEqual([
      ["claude-code", "CLAUDE_CONFIG_DIR"],
      ["pi", "tag"],
      ["codex", "CODEX_HOME"],
      ["opencode", "none"],
    ])
  })

  test("a home says which of its files holds the sign-in, and Claude Code where a sign-in kept elsewhere is named", () => {
    const signedIn = (kind: "claude-code" | "codex") => {
      const takes = ADAPTERS[kind].takes
      return takes.kind === "home" ? takes.home.signedIn : null
    }
    expect([signedIn("claude-code"), signedIn("codex")]).toEqual([
      { file: ".credentials.json", elsewhere: { file: ".claude.json", key: "oauthAccount" } },
      { file: "auth.json", elsewhere: null },
    ])
  })
})

describe("a role that holds none of its program's own tools", () => {
  test("runs on Claude Code and Pi, whose every own call waits on Tend's gate and whose built-in tools a launch leaves out, and not on Codex or OpenCode, which run some of theirs without asking the gate", () => {
    const made = { world: fakeWorld(FAKE_START).world, homes: "/homes" }
    expect(KINDS.map((kind) => [kind, ADAPTERS[kind].make(made, { kind, name: ProgramName.spelled(kind), machine: localMachine(), executable: `/bin/${kind}`, on: true }).can().holdsNone])).toEqual([
      ["claude-code", true],
      ["pi", true],
      ["codex", false],
      ["opencode", false],
    ])
  })
})

describe("the programs found on a launch PATH", () => {
  test("each adapter says the command its program is installed under, one for each kind Tend has an adapter for", () => {
    expect(KINDS.map((kind) => [kind, ADAPTERS[kind].command])).toEqual([
      ["claude-code", "claude"],
      ["pi", "pi"],
      ["codex", "codex"],
      ["opencode", "opencode"],
    ])
  })

  test("each kind is found at the first folder on the PATH that holds its command as a program, and the rest are missing, each called by the name its adapter knows it by", async () => {
    const files = memFiles()
    await files.writeProgram("/opt/tools/claude", PROGRAM)
    await files.writeProgram("/usr/local/bin/claude", PROGRAM)
    await files.writeProgram("/usr/local/bin/codex", PROGRAM)
    expect(await programsFound(ADAPTERS, files, "/opt/tools/:/usr/local/bin:/usr/bin")).toEqual([
      { kind: "found", adapter: "claude-code", called: "Claude Code", path: "/opt/tools/claude" },
      { kind: "missing", adapter: "pi", called: "Pi" },
      { kind: "found", adapter: "codex", called: "Codex", path: "/usr/local/bin/codex" },
      { kind: "missing", adapter: "opencode", called: "OpenCode" },
    ])
  })

  test("with no PATH, or one naming no folder that holds a program, every kind is missing", async () => {
    const files = memFiles()
    await files.writeProgram("/usr/local/bin/pi", PROGRAM)
    const missing = KINDS.map((adapter) => ({ kind: "missing" as const, adapter, called: ADAPTERS[adapter].called }))
    expect([await programsFound(ADAPTERS, files, null), await programsFound(ADAPTERS, files, ""), await programsFound(ADAPTERS, files, "/nowhere:relative/bin")]).toEqual([missing, missing, missing])
  })

  test("a file under the command's name that is not a program, or a folder of that name, is passed over for the next folder", async () => {
    const files = memFiles()
    await files.writeAtomic("/first/opencode", PROGRAM)
    await files.createDirAll("/first/pi")
    await files.writeProgram("/second/opencode", PROGRAM)
    const found = await programsFound(ADAPTERS, files, "/first:/second")
    expect(found.filter((one) => one.adapter === "opencode" || one.adapter === "pi")).toEqual([
      { kind: "missing", adapter: "pi", called: "Pi" },
      { kind: "found", adapter: "opencode", called: "OpenCode", path: "/second/opencode" },
    ])
  })
})
