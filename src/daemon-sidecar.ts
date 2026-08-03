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
import { openStateWriter } from "./state-writer"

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

const hosting = startContextHosting({
  contextsRoot,
  stateDirectory,
  writer,
})

const server = await startDaemonServer({
  socketPath,
  writer,
  procedures: {},
})

/* The pid the shell signals when it finds a daemon of another build holding
   this socket. Written even though this daemon is never the one being
   replaced, because the next one along will be replacing *it*. */
await writeFile(
  lockPath,
  JSON.stringify({ version: 1, pid: process.pid, uid: process.getuid?.() ?? 0 }),
)

/* The shutdown order is load-bearing: hosting drains its loops before the
   writer closes, so nothing left running can find the document gone. */
const leave = () => {
  void server
    .stop()
    .then(() => hosting.stop())
    .then(() => writer.close())
    .then(() => Promise.all([remove(lockPath), remove(socketPath)]))
    .then(() => {
      process.exit(0)
    })
}
process.once("SIGTERM", leave)
process.once("SIGINT", leave)
