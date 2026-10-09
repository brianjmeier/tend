import type { Timers } from "../../../packages/protocol/src/timers"

export type DiagnosticChild = { stdout: ReadableStream<Uint8Array>; exited: Promise<number>; kill(signal: number): void }
export type Launch = (command: readonly string[], input: string) => DiagnosticChild
export type ExplanationRunner = (input: string) => Promise<string>

const readBounded = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
  let bytes = 0
  let output = ""
  const decoder = new TextDecoder("utf-8", { fatal: true })
  for await (const chunk of stream) {
    bytes += chunk.length
    if (bytes > 16_384) throw new Error("Explanation output exceeded its limit")
    output += decoder.decode(chunk, { stream: true })
  }
  return output + decoder.decode()
}

export const createStandaloneRunner = (options: { bun: string; worker: string; runtimePackage: string; timers: Timers; budgetMs: number }): ExplanationRunner =>
  createExplanationRunner({
    command: [options.bun, options.worker, "--worker", options.runtimePackage],
    launch: (command, input) => Bun.spawn({ cmd: [...command], stdin: new Blob([input]), stdout: "pipe", stderr: "ignore" }),
    timers: options.timers,
    budgetMs: options.budgetMs,
  })
export const createExplanationRunner = (options: { launch: Launch; timers: Timers; command: readonly string[]; budgetMs: number }): ExplanationRunner => async (input) => {
  const child = options.launch(options.command, input)
  let timeout: unknown
  const deadline = new Promise<never>((_resolve, reject) => {
    timeout = options.timers.setTimeout(() => reject(new Error("Explanation budget exceeded")), options.budgetMs)
  })
  try {
    return await Promise.race([
      (async () => {
        const output = await readBounded(child.stdout)
        if (await child.exited !== 0) throw new Error("Explanation unavailable")
        return output
      })(), deadline,
    ])
  } catch (error) {
    child.kill(9)
    await child.exited
    throw error
  } finally {
    options.timers.clearTimeout(timeout)
  }
}
