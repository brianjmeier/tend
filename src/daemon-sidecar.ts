/**
 * The daemon's entry: parse the shell's argv, restore the state document,
 * serve the wire, and let the next daemon retire this one (§12).
 *
 * The state directory is the socket's directory — 0.1.7's paths, kept so the
 * cutover handshake can retire the installed daemon: socket at
 * `<data-dir>/tend.sock`, pid lock beside it at `<socket>.lock`, and now the
 * state document as a sibling. The shell also passes `--contexts-directory`
 * (and legacy flags this entry ignores); hosting reads it when discovery
 * lands.
 */

import { unlink, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

import { startContextHosting } from "./context-hosting"
import { startDaemonServer } from "./daemon-server"
import { buildProcedures, makeCommandProcedureResolver } from "./procedures"
import { assertEmbeddedProgramAdapterSources } from "./program-adapters/source"
import { createSessionHost } from "./session-host"
import { openStateWriter } from "./state-writer"

/* Arc D ships the exact tested Pi-extension bytes inside this executable;
   it does not mutate or place files into an installed program profile. */
assertEmbeddedProgramAdapterSources()

const argumentValue = (flag: string): string | undefined => {
  const at = Bun.argv.indexOf(flag)
  return at === -1 ? undefined : Bun.argv[at + 1]
}

const socketPath = (() => {
  const value = argumentValue("--socket-path")
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --socket-path.")
  }
  return value
})()

const contextsRoot = (() => {
  const value = argumentValue("--contexts-directory")
  if (value === undefined || !value.startsWith("/")) {
    throw new Error("The Tend daemon needs an absolute --contexts-directory.")
  }
  return value
})()

const lockPath = `${socketPath}.lock`

const remove = async (path: string) => {
  try {
    await unlink(path)
  } catch (error) {
    /* Already gone is the outcome asked for; anything else is not. */
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error
  }
}

const stateDirectory = dirname(socketPath)

const writer = await openStateWriter({ stateDirectory })

const sessions = createSessionHost({ writer, socketPath })

const hosting = startContextHosting({
  contextsRoot,
  stateDirectory,
  writer,
  sessions,
})

sessions.wireHosting({
  declaredFacts: (contextId) => hosting.declaredFacts(contextId),
  runArrival: (contextId, session) => hosting.runArrival(contextId, session),
})

/* Boot reconciliation, before the wire opens: the first pass registers
   adapters and the poll refreshes every restored session's alive fact, so
   the first snapshot a client reads is the reconciled world, never the raw
   restored document. */
await hosting.tick()
await sessions.pollOnce()
sessions.startPolling()

const server = await startDaemonServer({
  socketPath,
  writer,
  procedures: buildProcedures({
    sessions,
    drawContext: (contextId, view) => hosting.drawContext(contextId, view),
    commandTools: (contextId) => hosting.commandTools(contextId),
    reloadContext: (contextId, expectedFingerprint, retainedInvocationId) =>
      hosting.reload(contextId, expectedFingerprint, retainedInvocationId),
  }),
  views: hosting.views,
  resolveAgent: (token) => sessions.resolveAgent(token),
  resolveProcedure: makeCommandProcedureResolver(hosting.invokeCommand),
})

/* The pid the shell signals when it finds a daemon of another build holding
   this socket. Written even though this daemon is never the one being
   replaced, because the next one along will be replacing *it*. */
await writeFile(
  lockPath,
  JSON.stringify({ version: 1, pid: process.pid, uid: process.getuid?.() ?? 0 }),
)

/* The shutdown order is load-bearing: hosting drains its loops before the
   writer closes, so nothing left running can find the document gone. A
   failure along the way must not strand the socket and the lock — SIGTERM
   was consumed, so this is the one chance to clean up before the next
   daemon falls back to SIGKILL. */
const leave = async () => {
  let failed = false
  try {
    await server.stop()
    await hosting.stop()
    await sessions.stop()
    await writer.close()
  } catch (error) {
    failed = true
    console.error("[tend] shutdown did not finish cleanly:", error)
  }
  try {
    await Promise.all([remove(lockPath), remove(socketPath)])
  } catch (error) {
    failed = true
    console.error("[tend] socket cleanup failed:", error)
  }
  process.exit(failed ? 1 : 0)
}
process.once("SIGTERM", () => {
  void leave()
})
process.once("SIGINT", () => {
  void leave()
})
