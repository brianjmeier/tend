import { describe, expect, test } from "bun:test"

import { memFiles } from "../../world/src/fake"
import { ADAPTERS, programsFound } from "./adapters"
import { KINDS } from "./entries"

const PROGRAM = new TextEncoder().encode("#!/bin/sh\n")

describe("the programs found on a launch PATH", () => {
  test("each adapter says the command its program is installed under, one for each kind Tend has an adapter for", () => {
    expect(KINDS.map((kind) => [kind, ADAPTERS[kind].command])).toEqual([
      ["claude-code", "claude"],
      ["pi", "pi"],
      ["codex", "codex"],
      ["opencode", "opencode"],
    ])
  })

  test("each kind is found at the first folder on the PATH that holds its command as a program, and the rest are missing", async () => {
    const files = memFiles()
    await files.writeProgram("/opt/tools/claude", PROGRAM)
    await files.writeProgram("/usr/local/bin/claude", PROGRAM)
    await files.writeProgram("/usr/local/bin/codex", PROGRAM)
    expect(await programsFound(ADAPTERS, files, "/opt/tools/:/usr/local/bin:/usr/bin")).toEqual([
      { kind: "found", adapter: "claude-code", path: "/opt/tools/claude" },
      { kind: "missing", adapter: "pi" },
      { kind: "found", adapter: "codex", path: "/usr/local/bin/codex" },
      { kind: "missing", adapter: "opencode" },
    ])
  })

  test("with no PATH, or one naming no folder that holds a program, every kind is missing", async () => {
    const files = memFiles()
    await files.writeProgram("/usr/local/bin/pi", PROGRAM)
    const missing = KINDS.map((adapter) => ({ kind: "missing" as const, adapter }))
    expect([await programsFound(ADAPTERS, files, null), await programsFound(ADAPTERS, files, ""), await programsFound(ADAPTERS, files, "/nowhere:relative/bin")]).toEqual([missing, missing, missing])
  })

  test("a file under the command's name that is not a program, or a folder of that name, is passed over for the next folder", async () => {
    const files = memFiles()
    await files.writeAtomic("/first/opencode", PROGRAM)
    await files.createDirAll("/first/pi")
    await files.writeProgram("/second/opencode", PROGRAM)
    const found = await programsFound(ADAPTERS, files, "/first:/second")
    expect(found.filter((one) => one.adapter === "opencode" || one.adapter === "pi")).toEqual([
      { kind: "missing", adapter: "pi" },
      { kind: "found", adapter: "opencode", path: "/second/opencode" },
    ])
  })
})
