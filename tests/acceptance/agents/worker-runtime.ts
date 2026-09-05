/** Deterministic choreography inside the daemon-owned RPC process itself. */
import { mkdirSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { recordEvent } from "../terminal"

export const registerWorker = (sessionFile: string): void => {
  const home = process.env.TEND_A_HOME!
  const registry = join(home, "conversations")
  mkdirSync(registry, { recursive: true })
  writeFileSync(join(registry, `${basename(sessionFile)}.json`), JSON.stringify({
    pid: process.pid, sessionFile,
  }))
  recordEvent(home, { kind: "spawn", pid: process.pid, sessionFile, args: process.argv.slice(2) })
}

export const workerMarker = (message: string): { agent: string; tag: string } => {
  const match = message.match(/\[agent:([a-z][a-z-]*)(?:#([A-Za-z0-9_-]+))?\]/)
  return { agent: match?.[1] ?? "idle", tag: match?.[2] ?? "untagged" }
}

export const runWorker = async (message: string, sessionFile: string, resumed = false): Promise<void> => {
  const { agent, tag } = workerMarker(message)
  process.env.TEND_A_TAG = tag
  process.env.TEND_A_LAUNCH_ARGS = JSON.stringify([message])
  const allowed = ["idle", "once", "reporter", "coordinator", "inspector", "mailer"]
  if (!allowed.includes(agent)) throw new Error(`Unknown acceptance agent: ${agent}`)
  // A newly admitted slot may still be awaiting its session join. All scripts
  // begin only once that join is visible through the same API their peers use.
  if (tag !== "untagged") {
    const { ok } = await import("./wire")
    const id = basename(sessionFile, ".jsonl")
    const deadline = Date.now() + 20_000
    for (;;) {
      const inspected = await ok("actions.workers.inspect", {})
      if (inspected.workers.some((worker: any) => worker.sessionId === id)) break
      if (Date.now() >= deadline) throw new Error(`Worker ${id} never joined its admitted slot`)
      await Bun.sleep(25)
    }
  }
  // A continuation keeps its children; it does not delegate the original plan again.
  await import(`./${resumed && agent === "coordinator" ? "idle" : agent}.ts`)
}
