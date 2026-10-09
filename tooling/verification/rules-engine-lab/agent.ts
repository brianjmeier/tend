import { lstat } from "node:fs/promises"
import { join } from "node:path"
import { readStableRegularFile } from "../../../apps/daemon/src/state/stable-regular-file"
import { STATE_DOCUMENT_FILENAME } from "../../../apps/daemon/src/state/state-writer"

const refused = (): Error => new Error("No live, owned agent session credential is available in this lab.")

export const credentialForSession = async (root: string, sessionId: string): Promise<string> => {
  if (!/^sess-[a-z0-9-]{8,80}$/.test(sessionId)) throw refused()
  const stateDirectory = join(root, "daemon")
  const directory = await lstat(stateDirectory)
  if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== process.getuid?.() || (directory.mode & 0o777) !== 0o700) throw refused()
  const bytes = await readStableRegularFile({
    path: join(stateDirectory, STATE_DOCUMENT_FILENAME),
    maximumSize: 16 * 1024 * 1024,
    accepts: (stat) => stat.nlink === 1 && (stat.mode & 0o777) === 0o600 && stat.uid === process.getuid?.(),
    refused,
  })
  let value: unknown
  try { value = JSON.parse(new TextDecoder().decode(bytes)) } catch { throw refused() }
  if (typeof value !== "object" || value === null || !("stations" in value) || !Array.isArray(value.stations)) throw refused()
  const sessions = value.stations.flatMap((station: unknown) =>
    typeof station === "object" && station !== null && "sessions" in station && Array.isArray(station.sessions) ? station.sessions : [])
  const matching = sessions.filter((session: unknown) =>
    typeof session === "object" && session !== null && "id" in session && session.id === sessionId && "alive" in session && session.alive === true &&
    "run" in session && typeof session.run === "object" && session.run !== null && "kind" in session.run && session.run.kind === "conversation")
  if (matching.length !== 1 || !("token" in matching[0]) || typeof matching[0].token !== "string" || !/^[0-9a-f]{32}$/.test(matching[0].token)) throw refused()
  return matching[0].token
}
