/** A real private process for the child owner's lifecycle proofs; it speaks
 *  a two-word wire — `{ping: id}` answers `{pong: id}` — and never loads an
 *  agent or a model. Control lines: `{do: "..."}`. */
import { appendFileSync, existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { holdWhileParentLives, spawnBusyLoop } from "./busy-loop"

const args = process.argv.slice(2)
const flag = (name: string) => args[args.indexOf(name) + 1]
const directory = flag("--control-directory")
if (!args.includes("--control-directory") || !directory) throw new Error("A private control directory is required.")
writeFileSync(join(directory, "pid"), String(process.pid))
if (args.includes("--ignore-term")) {
  process.on("SIGTERM", () => writeFileSync(join(directory, "term"), "received"))
  holdWhileParentLives()
}
/* What a worker's shell leaves behind (CS-08): a busy loop backgrounded in
   this process's group, never waited on, that outlives this process unless
   the group is ended as a unit — but not the test run. */
if (args.includes("--background-loop")) {
  const loop = spawnBusyLoop(process.ppid)
  loop.unref()
  writeFileSync(join(directory, "loop-pid"), String(loop.pid))
}

const emit = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n")
const answer = async (frame: Record<string, unknown>) => {
  if (typeof frame.ping === "string") {
    appendFileSync(join(directory, "pings"), frame.ping + "\n")
    if (args.includes("--hold-pong")) {
      writeFileSync(join(directory, "held"), frame.ping)
      while (!existsSync(join(directory, "release"))) await Bun.sleep(5)
    }
    if (args.includes("--refuse-pong")) { emit({ refuse: frame.ping, why: "fixture refusal" }); return }
    emit({ pong: frame.ping })
    return
  }
  switch (frame.do) {
    case "exit":
      process.stderr.write("fixture exit\n")
      process.exit(3)
    case "framing":
      process.stdout.write("not JSON\n" + JSON.stringify({ line: "first second third" }) + "\r\n\n")
      process.stdout.write(JSON.stringify({ last: "unterminated" }))
      process.exit(0)
    case "overflow":
      process.stdout.write("x".repeat(32 * 1024 * 1024 + 1))
      return
    case "say":
      emit({ said: frame.text })
      return
    default:
      return
  }
}

let buffered = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk: string) => {
  buffered += chunk
  let newline = buffered.indexOf("\n")
  while (newline !== -1) {
    const line = buffered.slice(0, newline)
    buffered = buffered.slice(newline + 1)
    newline = buffered.indexOf("\n")
    let frame: unknown
    try { frame = JSON.parse(line) } catch { continue }
    if (typeof frame === "object" && frame !== null) void answer(frame as Record<string, unknown>)
  }
})
process.stdin.on("end", () => process.exit(0))
