import { existsSync, readdirSync } from "node:fs"
import { basename, join } from "node:path"
import type { Terminal } from "tend"
import { recordEvent, registerProcess, registeredProcess } from "./fixtures/events"

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const stop = (pid: number): void => { try { process.kill(-pid, "SIGKILL") } catch { try { process.kill(pid, "SIGKILL") } catch {} } }
export const acceptanceTerminal = (options: { home: string }): Terminal => {
  const children = new Map<string, ReturnType<typeof Bun.spawn>>()
  const pidFor = (id: string): number | undefined => registeredProcess(options.home, "terminals", id)?.pid
  const kill = async (id: string) => {
    const pid = pidFor(id)
    if (pid !== undefined) stop(pid)
    const child = children.get(id)
    if (child) { await child.exited; children.delete(id) }
    recordEvent(options.home, { kind: "kill", terminalSessionId: id })
  }
  return { id: "acceptance-process",
    spawn(launch) {
      const id = crypto.randomUUID()
      const child = Bun.spawn([launch.executable, ...(launch.args ?? [])], { cwd: launch.cwd,
        env: { ...process.env, ...launch.env }, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
      children.set(id, child)
      registerProcess(options.home, "terminals", id, { pid: child.pid })
      recordEvent(options.home, { kind: "spawn", pid: child.pid, args: launch.args ?? [], executable: launch.executable })
      return { result: Promise.resolve(id), retire: () => kill(id) }
    },
    alive: async (id) => { const pid = pidFor(id); return pid !== undefined && alive(pid) }, kill,
    attach: () => ({ argv: [] }),
  }
}
/** Reap every registered process, whichever side of the daemon registered it. */
export const stopEveryProcess = (home: string): void => {
  for (const section of ["terminals", "conversations"]) {
    const directory = join(home, section)
    if (!existsSync(directory)) continue
    for (const file of readdirSync(directory)) {
      const pid = registeredProcess(home, section, basename(file, ".json"))?.pid
      if (pid !== undefined && alive(pid)) stop(pid)
    }
  }
}
