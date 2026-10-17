import type { SshCommandResult } from "../machine-ssh"
import { REMOTE_BATCH_TAG } from "../remote-command-batch"

export type BatchStepRunner = (
  argv: readonly string[],
  stdin: string | undefined,
) => SshCommandResult | Promise<SshCommandResult>

const fromBase64 = (text: string): string => Buffer.from(text, "base64").toString("utf8")

const regexOfGlob = (glob: string): RegExp =>
  new RegExp(`^${glob.replace(/\[[^\]]+\]|[^[]/gu, (part) =>
    part.startsWith("[") ? part : part.replace(/[.*+?^${}()|\\/]/gu, "\\$&"))}$`, "u")

const batchOf = (argv: readonly string[]): readonly string[] | undefined => {
  const at = argv.indexOf(REMOTE_BATCH_TAG)
  return at >= 3 && argv[at - 2] === "-c" ? argv.slice(at - 3) : undefined
}

export const isRemoteBatch = (argv: readonly string[]): boolean => batchOf(argv) !== undefined

export const batchBound = (argv: readonly string[]): readonly string[] => argv.slice(0, argv.indexOf(REMOTE_BATCH_TAG) - 3)

export const answerRemoteBatch = async (
  argv: readonly string[],
  runStep: BatchStepRunner,
): Promise<SshCommandResult> => {
  const batch = batchOf(argv)
  if (batch === undefined) throw new Error("not a remote batch")
  return answerBatch(batch, runStep)
}

const answerBatch = async (argv: readonly string[], runStep: BatchStepRunner): Promise<SshCommandResult> => {
  const count = Number(argv[4])
  let cursor = 5
  let previous: "passed" | "refused" | "skipped" = "passed"
  let stdout = ""
  for (let index = 0; index < count; index += 1) {
    const argc = Number(argv[cursor])
    const input = argv[cursor + 1]!
    const expected = argv[cursor + 2]!
    const refusal = argv[cursor + 3]!
    const runs = argv[cursor + 4]!
    const step = argv.slice(cursor + 5, cursor + 5 + argc)
    cursor += 5 + argc
    if (runs === "after-a-refusal" && previous !== "refused") {
      previous = "skipped"
      stdout += `tend-batch-step ${index} skipped\n`
    } else {
      const answer = await runStep(step, input === "-" ? undefined : fromBase64(input))
      const passes = answer.exitCode === 0 && (expected === "-" || regexOfGlob(fromBase64(expected)).test(answer.stdout))
      previous = passes ? "passed" : "refused"
      stdout += `tend-batch-step ${index} ${previous} ${answer.exitCode} ${Buffer.from(answer.stdout, "utf8").toString("base64")}\n`
      if (!passes && refusal === "stop") return { exitCode: 0, stdout: `${stdout}tend-batch-end\n`, stderr: "" }
    }
  }
  return { exitCode: 0, stdout: `${stdout}tend-batch-end\n`, stderr: "" }
}

export const batchSteps = (wrapped: readonly string[]): readonly (readonly string[])[] => {
  const argv = batchOf(wrapped)
  if (argv === undefined) throw new Error("not a remote batch")
  const count = Number(argv[4])
  const steps: string[][] = []
  let cursor = 5
  for (let index = 0; index < count; index += 1) {
    const argc = Number(argv[cursor])
    steps.push(argv.slice(cursor + 5, cursor + 5 + argc))
    cursor += 5 + argc
  }
  return steps
}
