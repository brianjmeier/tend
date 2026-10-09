import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export type AcceptanceEvent = { at: number; kind: string; [key: string]: unknown }
export const recordEvent = (home: string, event: Record<string, unknown>): void => {
  appendFileSync(join(home, "events.log"), `${JSON.stringify({ at: Date.now(), ...event })}\n`)
}
export const readEvents = (home: string): AcceptanceEvent[] => {
  const path = join(home, "events.log")
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []
}

export type ProcessRegistration = { pid: number; [key: string]: unknown }
const registrationPath = (home: string, section: string, key: string) => {
  if (!["terminals", "conversations"].includes(section) || !/^[a-zA-Z0-9-]{1,100}$/.test(key)) throw new Error("Invalid private process registration.")
  return join(home, section, `${key}.json`)
}
export const registerProcess = (home: string, section: string, key: string, registration: ProcessRegistration): void => {
  const path = registrationPath(home, section, key)
  mkdirSync(join(home, section), { recursive: true, mode: 0o700 })
  writeFileSync(path, JSON.stringify(registration), { mode: 0o600 })
}
export const registeredProcess = (home: string, section: string, key: string): ProcessRegistration | undefined => {
  const path = registrationPath(home, section, key)
  if (!existsSync(path)) return undefined
  const info = lstatSync(path)
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o600) throw new Error("Private process registration is not owned.")
  return JSON.parse(readFileSync(path, "utf8"))
}
