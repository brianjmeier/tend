import type { Tend } from "tend"

export type CommandResult = {
  exitCode: number
  stdout: string
  stderr: string
}

export type CommandOptions = {
  cwd?: string
  timeoutMs?: number
  termGraceMs?: number
}

export interface CommandRunner {
  run(
    argv: readonly string[],
    options?: CommandOptions,
  ): Promise<CommandResult>
}

type RunnerDefaults = {
  timeoutMs?: number
  termGraceMs?: number
  maxOutputBytes?: number
}

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_TERM_GRACE_MS = 250
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1_024 * 1_024

const positiveBound = (value: number, fallback: number): number =>
  Number.isSafeInteger(value) && value > 0 ? value : fallback

const drain = async (
  stream: ReadableStream<Uint8Array>,
  maximum: number,
): Promise<{ text: string; overflow: boolean }> => {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let captured = 0
  let total = 0
  let overflow = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (captured < maximum) {
        const available = maximum - captured
        const kept = value.byteLength <= available ? value : value.slice(0, available)
        chunks.push(kept)
        captured += kept.byteLength
      }
      if (total > maximum) overflow = true
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(captured)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { text: new TextDecoder().decode(bytes), overflow }
}

const waitsFor = async (
  promise: Promise<unknown>,
  milliseconds: number,
): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise.then(() => true, () => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), milliseconds)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export const createCommandRunner = (
  tend: Pick<Tend, "manage">,
  defaults: RunnerDefaults = {},
): CommandRunner => ({
  run: (argv, options = {}) => {
    if (argv.length === 0 || argv.some((argument) => typeof argument !== "string")) {
      return Promise.reject(new Error("The command arguments are invalid."))
    }
    const timeoutMs = positiveBound(
      options.timeoutMs ?? defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
    )
    const termGraceMs = positiveBound(
      options.termGraceMs ?? defaults.termGraceMs ?? DEFAULT_TERM_GRACE_MS,
      DEFAULT_TERM_GRACE_MS,
    )
    const maxOutputBytes = positiveBound(
      defaults.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
      DEFAULT_MAX_OUTPUT_BYTES,
    )
    return tend.manage(() => {
      const child = Bun.spawn([...argv], {
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        detached: true,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      })
      const exited = child.exited
      const stdout = drain(child.stdout, maxOutputBytes)
      const stderr = drain(child.stderr, maxOutputBytes)
      const completed = Promise.all([exited, stdout, stderr])
      let completionSettled = false
      void completed.then(
        () => {
          completionSettled = true
        },
        () => {
          completionSettled = true
        },
      )
      const signalGroup = (signal: NodeJS.Signals): void => {
        try {
          process.kill(-child.pid, signal)
          return
        } catch {
          // Fall back when the process group already exited or is unavailable.
        }
        try {
          child.kill(signal)
        } catch {
          // The completion promise below is the reaping authority.
        }
      }
      let timeOut!: (error: Error) => void
      const timedOut = new Promise<Error>((resolve) => {
        timeOut = resolve
      })
      const timeout = setTimeout(
        () => timeOut(new Error(`${argv[0]} timed out after ${timeoutMs}ms.`)),
        timeoutMs,
      )
      const result = Promise.race([
        completed.then(
          (value) => ({ kind: "complete" as const, value }),
          (error: unknown) => ({ kind: "failure" as const, error }),
        ),
        timedOut.then((error) => ({ kind: "failure" as const, error })),
      ]).then((first) => {
        if (first.kind === "failure") throw first.error
        const [exitCode, capturedStdout, capturedStderr] = first.value
        if (capturedStdout.overflow || capturedStderr.overflow) {
          throw new Error(`${argv[0]} produced too much output.`)
        }
        return {
          exitCode,
          stdout: capturedStdout.text,
          stderr: capturedStderr.text,
        }
      })
      return {
        result,
        teardown: async () => {
          clearTimeout(timeout)
          if (!completionSettled) {
            signalGroup("SIGTERM")
            if (!(await waitsFor(completed, termGraceMs))) {
              signalGroup("SIGKILL")
            }
          }
          await completed.catch(() => {})
        },
      }
    })
  },
})
