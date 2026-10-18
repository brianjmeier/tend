export type CommandResult = { exitCode: number; stdout: string; stderr: string }

type RunOptions = { env?: Record<string, string>; stdin?: string; cwd?: string; timeoutMs: number }

export const run = async (argv: readonly string[], options: RunOptions): Promise<CommandResult> => {
  const child = Bun.spawn([...argv], {
    ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
    stdout: "pipe", stderr: "pipe",
    env: options.env ?? { PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin", HOME: process.env.HOME ?? "/" },
    timeout: options.timeoutMs, killSignal: "SIGKILL",
  })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { exitCode, stdout, stderr }
}

export const mustRun = async (argv: readonly string[], options: RunOptions): Promise<string> => {
  const result = await run(argv, options)
  if (result.exitCode !== 0) throw new Error(`${argv.slice(0, 3).join(" ")} exited ${result.exitCode}: ${(result.stderr || result.stdout).trim().slice(-2000)}`)
  return result.stdout
}

export const waitFor = async <T>(what: string, timeoutMs: number, attempt: () => Promise<T | undefined>, explain: () => Promise<string> = async () => ""): Promise<T> => {
  const deadline = performance.now() + timeoutMs
  let lastError = ""
  while (performance.now() < deadline) {
    try {
      const value = await attempt()
      if (value !== undefined) return value
    } catch (error) { lastError = error instanceof Error ? error.message : String(error) }
    await Bun.sleep(250)
  }
  const detail = await explain()
  throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)} s waiting for ${what}.${lastError ? ` Last error: ${lastError}` : ""}${detail ? `\n${detail}` : ""}`)
}
