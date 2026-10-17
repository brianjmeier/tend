import { describe, expect, test } from "bun:test"

import type { SshCommandResult } from "./machine-ssh"
import {
  decodeRemoteBatch,
  printsShape,
  remoteBatchCommand,
  runRemoteBatch,
  RemoteBatchUnanswered,
  type RemoteBatchStep,
  type StdoutShape,
} from "./remote-command-batch"
import { answerRemoteBatch } from "./test-support/remote-batch"

const spawn = async (argv: readonly string[], stdin: string | undefined): Promise<SshCommandResult> => {
  const child = Bun.spawn([...argv], {
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { exitCode, stdout, stderr }
}

const proof: StdoutShape = [{ literal: "proved-v1 " }, { oneOf: "abcdefghijklmnopqrstuvwxyz234567", count: 4 }, { literal: "\n" }]

const step = (argv: readonly string[], overrides: Partial<RemoteBatchStep> = {}): RemoteBatchStep => ({
  argv,
  stdin: undefined,
  passes: "exit-zero",
  whenRefused: "stop",
  runs: "always",
  ...overrides,
})

const shell = (script: string): readonly string[] => ["/bin/sh", "-c", script, "tend-batch-test-step"]

const both = async (steps: readonly RemoteBatchStep[]) => {
  const command = remoteBatchCommand(steps)
  const real = await spawn(command, undefined)
  const emulated = await answerRemoteBatch(command, spawn)
  return { real, emulated, records: decodeRemoteBatch(real, steps) }
}

describe("a remote command batch", () => {
  test("runs every step in one shell, hands each its own input, and answers each step's exit and output", async () => {
    const steps = [
      step(shell("printf 'moved\\n'")),
      step(shell("cat"), { stdin: "it's a 'quoted' $HOME\nsecond line\n" }),
      step(shell("printf ''")),
      step(shell("printf 'no newline'")),
    ]
    const { real, emulated, records } = await both(steps)

    expect(real.stdout).toBe(emulated.stdout)
    expect(records).toEqual([
      { verdict: "passed", exitCode: 0, stdout: "moved\n" },
      { verdict: "passed", exitCode: 0, stdout: "it's a 'quoted' $HOME\nsecond line\n" },
      { verdict: "passed", exitCode: 0, stdout: "" },
      { verdict: "passed", exitCode: 0, stdout: "no newline" },
    ])
  })

  test("stops at the first refused step, so no later step runs", async () => {
    const steps = [
      step(shell("printf one")),
      step(shell("printf two; exit 3")),
      step(shell("echo ran >&2; exit 0")),
    ]
    const { real, emulated, records } = await both(steps)

    expect(real.stdout).toBe(emulated.stdout)
    expect(real.stderr).toBe("")
    expect(records).toEqual([
      { verdict: "passed", exitCode: 0, stdout: "one" },
      { verdict: "refused", exitCode: 3, stdout: "two" },
    ])
  })

  test("a step that must print a shape is refused for any other output, even on a clean exit", async () => {
    const steps = [
      step(shell("printf 'proved-v1 ab2z\\n'"), { passes: { prints: proof } }),
      step(shell("printf 'proved-v1 AB2Z\\n'"), { passes: { prints: proof } }),
      step(shell("exit 0")),
    ]
    const { real, emulated, records } = await both(steps)

    expect(real.stdout).toBe(emulated.stdout)
    expect(records).toEqual([
      { verdict: "passed", exitCode: 0, stdout: "proved-v1 ab2z\n" },
      { verdict: "refused", exitCode: 0, stdout: "proved-v1 AB2Z\n" },
    ])
  })

  test("a step that runs after a refusal stands in for the one before it and is skipped when that one passed", async () => {
    const inert: StdoutShape = [{ literal: "inert-v1\n" }]
    const whenInert = [
      step(shell("printf 'inert-v1\\n'"), { passes: { prints: inert }, whenRefused: "continue" }),
      step(shell("printf 'proved-v1 aaaa\\n'"), { passes: { prints: proof }, runs: "after-a-refusal" }),
      step(shell("printf started")),
    ]
    const whenEnrolled = [
      step(shell("exit 1"), { passes: { prints: inert }, whenRefused: "continue" }),
      step(shell("printf 'proved-v1 aaaa\\n'"), { passes: { prints: proof }, runs: "after-a-refusal" }),
      step(shell("printf started")),
    ]
    const inertRun = await both(whenInert)
    const enrolledRun = await both(whenEnrolled)

    expect(inertRun.real.stdout).toBe(inertRun.emulated.stdout)
    expect(enrolledRun.real.stdout).toBe(enrolledRun.emulated.stdout)
    expect(inertRun.records).toEqual([
      { verdict: "passed", exitCode: 0, stdout: "inert-v1\n" },
      { verdict: "skipped" },
      { verdict: "passed", exitCode: 0, stdout: "started" },
    ])
    expect(enrolledRun.records).toEqual([
      { verdict: "refused", exitCode: 1, stdout: "" },
      { verdict: "passed", exitCode: 0, stdout: "proved-v1 aaaa\n" },
      { verdict: "passed", exitCode: 0, stdout: "started" },
    ])
  })

  test("argv words reach each step exactly, whatever their quoting", async () => {
    const words = ["a b", "it's", "$(echo no)", "*", "-", "--", "\\n", "tab\there"]
    const steps = [step(["/bin/sh", "-c", 'for word do printf "%s|" "$word"; done', "tend-words", ...words])]
    const { records } = await both(steps)
    expect(records).toEqual([{ verdict: "passed", exitCode: 0, stdout: `${words.join("|")}|` }])
  })

  test("a step whose output is not UTF-8 still answers", async () => {
    const { records } = await both([step(shell("printf '\\377\\n'"))])
    expect(records).toEqual([{ verdict: "passed", exitCode: 0, stdout: "�\n" }])
  })

  test("an answer cut short, out of order or claiming another verdict is no answer", () => {
    const steps = [step(["true"]), step(["true"])]
    const answer = (stdout: string): SshCommandResult => ({ exitCode: 0, stdout, stderr: "" })
    expect(decodeRemoteBatch(answer("tend-batch-step 0 passed 0 \n"), steps)).toBeUndefined()
    expect(decodeRemoteBatch(answer("tend-batch-step 0 passed 0 \ntend-batch-end\n"), steps)).toBeUndefined()
    expect(decodeRemoteBatch(answer("tend-batch-step 1 passed 0 \ntend-batch-step 0 passed 0 \ntend-batch-end\n"), steps)).toBeUndefined()
    expect(decodeRemoteBatch(answer("tend-batch-step 0 passed 1 \ntend-batch-end\n"), steps)).toBeUndefined()
    expect(decodeRemoteBatch({ exitCode: 255, stdout: "", stderr: "" }, steps)).toBeUndefined()
    expect(decodeRemoteBatch(answer("tend-batch-step 0 refused 1 \ntend-batch-end\n"), steps)).toEqual([
      { verdict: "refused", exitCode: 1, stdout: "" },
    ])
  })

  test("a transport failure stays the transport's, and an answer that is not whole reads as unanswered", async () => {
    const steps = [step(["true"])]
    const lost = new Error("link lost")
    await expect(runRemoteBatch(async () => { throw lost }, steps, 1_000)).rejects.toBe(lost)
    await expect(runRemoteBatch(async () => ({ exitCode: 255, stdout: "", stderr: "" }), steps, 1_000)).rejects.toBeInstanceOf(RemoteBatchUnanswered)
  })

  test("a shape matches only its whole output", () => {
    expect(printsShape("proved-v1 abcd\n", proof)).toBe(true)
    expect(printsShape("proved-v1 abcd\nmore", proof)).toBe(false)
    expect(printsShape("proved-v1 abc\n", proof)).toBe(false)
    expect(printsShape("proved-v1 abc1\n", proof)).toBe(false)
  })
})
