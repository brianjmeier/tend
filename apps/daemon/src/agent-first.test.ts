import { afterEach, expect, test } from "bun:test"

import { startedBy } from "../../../packages/protocol/src/index"
import { cleanupScratch, composedAs, rpc, rpcAnswer, scratch, shaping, socketOf, UNTOLD } from "./test-support/compose-harness"

afterEach(cleanupScratch)

const fresh = async () => {
  const under = await scratch()
  const was = shaping.world
  shaping.world = (world) => {
    const vars = { HOME: under, PATH: "/example/bin" }
    return { ...world, env: { vars: () => vars, var: (name) => vars[name as keyof typeof vars] ?? null }, files: { ...world.files, isProgram: async (path) => path === "/example/bin/claude" } }
  }
  try {
    return await socketOf(await composedAs(UNTOLD, under, []), under)
  } finally {
    shaping.world = was
  }
}

test("the first local Home is kept with the detected program, a reviewer and a real running session before the first message", async () => {
  const daemon = await fresh()
  try {
    const start = () => rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine: "local", program: "claude-code" })
    const answer = await start()
    const id = startedBy(answer)
    expect(id).not.toBeNull()
    expect(daemon.program.launches()).toHaveLength(1)
    const values = await rpcAnswer(daemon, "settings.list", daemon.app, {})
    const value = (name: string) => values.find((one) => one.setting.id === name)?.setting.value
    expect(value("programs")).toEqual([{ name: "claude-code", kind: "claude-code", machine: "local", executable: "/example/bin/claude", on: true }])
    expect(value("models.ladders")).toMatchObject([
      { name: "Standard", kind: "accounts" },
      { name: "Standard", kind: "models" },
      { name: "safety-reviewer", kind: "accounts" },
      { name: "safety-reviewer", kind: "models" },
    ])
    expect([value("gate.safety"), value("first-run")]).toEqual(["reviewing", "answered"])
    expect((await start()).kind).toBe("refused")
    expect(daemon.program.launches()).toHaveLength(1)
  } finally {
    await daemon.stop()
  }
})

test("two primary windows racing to create Home leave one running Home", async () => {
  const daemon = await fresh()
  try {
    const start = () => rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine: "local", program: "claude-code" })
    const answers = await Promise.all([start(), start()])
    expect(answers.map((one) => one.kind).sort()).toEqual(["done", "refused"])
    expect(await rpcAnswer(daemon, "tendies.list", daemon.app, {})).toHaveLength(1)
    expect(daemon.program.launches()).toHaveLength(1)
  } finally {
    await daemon.stop()
  }
})

test("a missing or unrecognized program, a supplied path and a remote target cannot create Home", async () => {
  const daemon = await fresh()
  try {
    for (const program of ["pi", "/example/bin/claude", "unknown"]) {
      const answer = await rpcAnswer(daemon, "tendies.startHome", daemon.app, { machine: "local", program })
      expect(answer.kind).toBe("refused")
    }
    expect((await rpc(daemon, "tendies.startHome", daemon.app, { machine: "local", program: "claude-code", path: "/something" })).status).toBe(400)
    expect((await rpc(daemon, "tendies.startHome", daemon.app, { machine: "remote", program: "claude-code" })).status).toBe(400)
    expect(await rpcAnswer(daemon, "tendies.list", daemon.app, {})).toEqual([])
    expect(daemon.program.launches()).toHaveLength(0)
  } finally {
    await daemon.stop()
  }
})
