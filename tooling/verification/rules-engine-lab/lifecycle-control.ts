import { existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

type ControlRecord = { version: 1; root: string; directory: string; socket: string; receipt: string }
type Action = "restart" | "stop"
const RECORD = "lab-control.json"
const privateDirectory = (path: string): void => {
  const info = lstatSync(path)
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700 || realpathSync(path) !== path) throw new Error("Lab control directory is not private and owned.")
}
const readControl = (root: string): ControlRecord => {
  privateDirectory(root)
  const path = join(root, RECORD)
  const info = lstatSync(path)
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o600) throw new Error("Lab control record is not private and owned.")
  const record = JSON.parse(readFileSync(path, "utf8")) as ControlRecord
  if (record.version !== 1 || record.root !== root || record.socket !== join(record.directory, "control.sock") || !/^[0-9a-f-]{36}$/.test(record.receipt)) throw new Error("Lab control receipt does not match this root.")
  privateDirectory(record.directory)
  const socket = lstatSync(record.socket)
  if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== process.getuid?.()) throw new Error("Lab control socket is not owned.")
  return record
}
export const openLabControl = (root: string, onAction: (action: Action) => void, ids: { newId(): string }) => {
  privateDirectory(root)
  const path = join(root, RECORD)
  if (existsSync(path)) throw new Error("Lab control already has an owner.")
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "tend-lab-control-"))
  const record: ControlRecord = { version: 1, root, directory, socket: join(directory, "control.sock"), receipt: ids.newId() }
  let server: ReturnType<typeof Bun.serve>
  try {
    writeFileSync(path, JSON.stringify(record), { mode: 0o600, flag: "wx" })
    server = Bun.serve({ unix: record.socket, fetch: (incoming) => {
      if (incoming.headers.get("authorization") !== `Bearer ${record.receipt}`) return Response.json({ error: "Lab control receipt was refused." }, { status: 403 })
      const action = new URL(incoming.url).pathname.slice(1)
      if (action !== "restart" && action !== "stop") return Response.json({ error: "Unknown lab control operation." }, { status: 404 })
      onAction(action)
      return Response.json({ accepted: true })
    } })
  } catch (error) {
    if (existsSync(path)) unlinkSync(path)
    if (existsSync(record.socket)) unlinkSync(record.socket)
    rmdirSync(directory)
    throw error
  }
  return { close: async (): Promise<void> => {
    server.stop(true)
    if (existsSync(record.socket)) unlinkSync(record.socket)
    if (readFileSync(path, "utf8") !== JSON.stringify(record)) throw new Error("Lab control receipt changed during release.")
    unlinkSync(path)
    rmdirSync(directory)
  } }
}
export const requestLabControl = async (root: string, action: Action): Promise<void> => {
  const record = readControl(root)
  const response = await fetch(`http://tend.local/${action}`, { unix: record.socket, method: "POST", headers: { authorization: `Bearer ${record.receipt}` }, signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`Lab control ${action} refused: ${response.status}.`)
}
