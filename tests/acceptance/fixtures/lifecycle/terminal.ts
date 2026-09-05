import type { Terminal } from "tend"

/** Process transport: execute the launch as declared, with no command rewriting. */
export const processTerminal = (): Terminal => {
  const children = new Map<string, ReturnType<typeof Bun.spawn>>()
  const kill = async (id: string) => {
    const child = children.get(id)
    if (!child) return
    child.kill("SIGKILL")
    await child.exited
    children.delete(id)
  }
  return {
    id: "lifecycle-process",
    spawn(launch) {
      const id = crypto.randomUUID()
      const child = Bun.spawn([launch.executable, ...(launch.args ?? [])], {
        cwd: launch.cwd, env: { ...process.env, ...launch.env }, stdin: "ignore", stdout: "ignore", stderr: "ignore",
      })
      children.set(id, child)
      return { result: Promise.resolve(id), retire: () => kill(id) }
    },
    alive: async (id) => { const child = children.get(id); return child !== undefined && child.exitCode === null },
    kill,
    attach: () => ({ argv: [] }),
  }
}
