import type { SshCommandResult } from "./machine-ssh"

export type StdoutShape = readonly (
  | Readonly<{ literal: string }>
  | Readonly<{ oneOf: string; count: number }>
)[]

export type RemoteBatchStep = Readonly<{
  argv: readonly string[]
  stdin: string | undefined
  passes: "exit-zero" | Readonly<{ prints: StdoutShape }>
  whenRefused: "stop" | "continue"
  runs: "always" | "after-a-refusal"
}>

export type RemoteBatchRecord =
  | Readonly<{ verdict: "skipped" }>
  | Readonly<{ verdict: "passed" | "refused"; exitCode: number; stdout: string }>

export class RemoteBatchUnanswered extends Error {
  constructor(cause: unknown) {
    super("The remote command batch did not answer.", { cause })
    this.name = "RemoteBatchUnanswered"
  }
}

export const REMOTE_BATCH_TAG = "tend-remote-batch"

const GLOB_SPECIAL = /[*?[\]\\!^-]/

const globOf = (shape: StdoutShape): string =>
  shape.map((part) => {
    if ("literal" in part) {
      if (part.literal.length === 0 || /[*?[\]\\]/.test(part.literal)) throw new Error("The batch stdout shape was refused.")
      return part.literal
    }
    if (part.oneOf.length === 0 || GLOB_SPECIAL.test(part.oneOf) || !Number.isInteger(part.count) || part.count < 1) {
      throw new Error("The batch stdout shape was refused.")
    }
    return `[${part.oneOf}]`.repeat(part.count)
  }).join("")

export const printsShape = (stdout: string, shape: StdoutShape): boolean => {
  let at = 0
  for (const part of shape) {
    if ("literal" in part) {
      if (!stdout.startsWith(part.literal, at)) return false
      at += part.literal.length
    } else {
      const run = stdout.slice(at, at + part.count)
      if (run.length !== part.count || [...run].some((character) => !part.oneOf.includes(character))) return false
      at += part.count
    }
  }
  return at === stdout.length
}

const stepPasses = (step: RemoteBatchStep, answer: Readonly<{ exitCode: number; stdout: string }>): boolean =>
  answer.exitCode === 0 && (step.passes === "exit-zero" || printsShape(answer.stdout, step.passes.prints))

const base64 = (text: string): string => Buffer.from(text, "utf8").toString("base64")

const RUN_REMOTE_BATCH = `
set -eu
case "$1" in (''|*[!0-9]*) exit 2 ;; esac
count=$1
shift
run_first() {
  take=$1
  shift
  total=$#
  seen=0
  for argument do
    if [ "$seen" -lt "$take" ]; then set -- "$@" "$argument"; fi
    seen=$((seen + 1))
  done
  shift "$total"
  "$@"
}
decoded() {
  printf '%s' "$1" | base64 -d
}
index=0
previous=passed
stopped=false
while [ "$index" -lt "$count" ] && [ "$stopped" = false ]; do
  [ "$#" -ge 5 ]
  argc=$1
  input=$2
  expected=$3
  refusal=$4
  runs=$5
  shift 5
  case "$argc" in (''|*[!0-9]*) exit 2 ;; esac
  [ "$argc" -ge 1 ]
  [ "$#" -ge "$argc" ]
  if [ "$runs" = after-a-refusal ] && [ "$previous" != refused ]; then
    previous=skipped
    printf 'tend-batch-step %s skipped\\n' "$index"
  else
    set +e
    if [ "$input" = - ]; then
      output=$(run_first "$argc" "$@" </dev/null; printf ' %s' "$?")
    else
      output=$(decoded "$input" | run_first "$argc" "$@"; printf ' %s' "$?")
    fi
    set -e
    code=\${output##* }
    output=\${output% *}
    previous=refused
    if [ "$code" = 0 ]; then
      if [ "$expected" = - ]; then
        previous=passed
      else
        pattern=$(decoded "$expected"; printf .)
        pattern=\${pattern%.}
        case $output in ($pattern) previous=passed ;; esac
      fi
    fi
    printf 'tend-batch-step %s %s %s ' "$index" "$previous" "$code"
    printf '%s' "$output" | base64 | tr -d '\\n'
    printf '\\n'
    if [ "$previous" = refused ] && [ "$refusal" = stop ]; then stopped=true; fi
  fi
  shift "$argc"
  index=$((index + 1))
done
printf 'tend-batch-end\\n'
`

export const remoteBatchCommand = (steps: readonly RemoteBatchStep[]): readonly string[] => [
  "/bin/sh",
  "-c",
  RUN_REMOTE_BATCH,
  REMOTE_BATCH_TAG,
  String(steps.length),
  ...steps.flatMap((step) => {
    if (step.argv.length === 0 || step.stdin === "") throw new Error("A batch step names no command or an empty input.")
    return [
      String(step.argv.length),
      step.stdin === undefined ? "-" : base64(step.stdin),
      step.passes === "exit-zero" ? "-" : base64(globOf(step.passes.prints)),
      step.whenRefused,
      step.runs,
      ...step.argv,
    ]
  }),
]

const RECORD_LINE = /^tend-batch-step (0|[1-9][0-9]{0,3}) (?:(skipped)|(passed|refused) ([0-9]{1,3}) ([A-Za-z0-9+/=]*))$/

export const decodeRemoteBatch = (
  answer: SshCommandResult,
  steps: readonly RemoteBatchStep[],
): readonly RemoteBatchRecord[] | undefined => {
  if (answer.exitCode !== 0 || !answer.stdout.endsWith("tend-batch-end\n")) return undefined
  const lines = answer.stdout.slice(0, -"tend-batch-end\n".length).split("\n")
  const recordLines = lines.at(-1) === "" ? lines.slice(0, -1) : lines
  if (recordLines.length > steps.length) return undefined
  const records: RemoteBatchRecord[] = []
  for (const [index, line] of recordLines.entries()) {
    const match = RECORD_LINE.exec(line)
    const step = steps[index]
    if (match === null || step === undefined || Number(match[1]) !== index) return undefined
    if (match[2] === "skipped") {
      if (step.runs !== "after-a-refusal" || records.at(-1)?.verdict === "refused") return undefined
      records.push({ verdict: "skipped" })
    } else {
      const bytes = Buffer.from(match[5]!, "base64")
      if (bytes.toString("base64") !== match[5]) return undefined
      const stdout = bytes.toString("utf8")
      const record = { exitCode: Number(match[4]), stdout }
      const verdict = stepPasses(step, record) ? "passed" : "refused"
      if (verdict !== match[3]) return undefined
      records.push({ verdict, ...record })
    }
  }
  const last = records.at(-1)
  const stoppedEarly = records.length < steps.length
  if (stoppedEarly && (last?.verdict !== "refused" || steps[records.length - 1]?.whenRefused !== "stop")) return undefined
  return records
}

export const runRemoteBatch = async (
  execute: (argv: readonly string[], options: { readonly timeoutMs: number }) => Promise<SshCommandResult>,
  steps: readonly RemoteBatchStep[],
  timeoutMs: number,
): Promise<readonly RemoteBatchRecord[]> => {
  const answer = await execute(remoteBatchCommand(steps), { timeoutMs })
  const records = decodeRemoteBatch(answer, steps)
  if (records === undefined) throw new RemoteBatchUnanswered(new Error(answer.stderr.trim() || `The batch exited ${answer.exitCode}.`))
  return records
}
