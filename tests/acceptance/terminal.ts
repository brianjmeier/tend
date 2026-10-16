import { createHash } from "node:crypto"
import { existsSync, readdirSync } from "node:fs"
import { basename, join } from "node:path"
import type { Terminal } from "tend"
import { recordEvent, registerProcess, registeredProcess } from "./fixtures/events"
import { hostProcessTimers, privateProcesses, type ProcessTimers } from "./private-process"

const receiptFor = (home: string, id: string): string | undefined => {
  const entry = registeredProcess(home, "terminals", id)
  if (entry === undefined) return undefined
  if (typeof entry.receipt !== "string" || !/^[0-9a-f-]{36}$/.test(entry.receipt)) throw new Error(`Terminal ${id} has no owned process receipt.`)
  return entry.receipt
}
export const acceptanceTerminal = (options: { home: string }): Terminal => {
  const owner = privateProcesses(options.home, hostProcessTimers)
  const kill = async (id: string): Promise<void> => {
    const receipt = receiptFor(options.home, id)
    if (receipt === undefined) return
    await owner.kill(id, receipt)
    recordEvent(options.home, { kind: "kill", terminalSessionId: id })
  }
  return { id: `acceptance-process-${createHash("sha256").update(options.home).digest("hex").slice(0, 12)}`,
    spawn(launch) {
      const id = crypto.randomUUID()
      const result = owner.spawn(id, launch).then(async ({ pid, receipt }) => {
        try {
          registerProcess(options.home, "terminals", id, { pid, receipt })
          recordEvent(options.home, { kind: "spawn", pid, args: launch.args ?? [], executable: launch.executable })
          return id
        } catch (error) {
          try { await owner.kill(id, receipt) }
          catch (cleanup) { throw new AggregateError([error, cleanup], "Private terminal registration and cleanup failed.") }
          throw error
        }
      })
      return { result, retire: async () => { await result; await kill(id) } }
    },
    alive: async (id) => { const receipt = receiptFor(options.home, id); return receipt !== undefined && owner.alive(id, receipt) },
    kill,
    attach: () => ({ argv: [] }),
  }
}
export const stopEveryProcess = async (home: string, timers: ProcessTimers): Promise<void> => {
  const terminal = acceptanceTerminal({ home })
  const directory = join(home, "terminals")
  if (existsSync(directory)) for (const file of readdirSync(directory).filter((name) => name.endsWith(".json"))) await terminal.kill(basename(file, ".json"), {})
  const conversations = join(home, "conversations")
  if (existsSync(conversations)) for (const file of readdirSync(conversations).filter((name) => name.endsWith(".json"))) {
    const entry = registeredProcess(home, "conversations", basename(file, ".json"))
    if (entry !== undefined) {
      try { process.kill(entry.pid, 0) }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") continue; throw error }
      throw new Error(`Conversation ${file} still has a registered process; the acceptance owner will not signal an unverified PID.`)
    }
  }
  await privateProcesses(home, timers).shutdown()
}
