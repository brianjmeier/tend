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

export const isRemoteBatch = (argv: readonly string[]): boolean => argv[3] === REMOTE_BATCH_TAG

export const answerRemoteBatch = async (
  argv: readonly string[],
  runStep: BatchStepRunner,
): Promise<SshCommandResult> => {
  if (!isRemoteBatch(argv)) throw new Error("not a remote batch")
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

export const batchSteps = (argv: readonly string[]): readonly (readonly string[])[] => {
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
