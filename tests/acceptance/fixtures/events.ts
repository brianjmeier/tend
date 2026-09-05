import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export type AcceptanceEvent = { at: number; kind: string; [key: string]: unknown }
export const recordEvent = (home: string, event: Record<string, unknown>): void => {
  appendFileSync(join(home, "events.log"), `${JSON.stringify({ at: Date.now(), ...event })}\n`)
}
export const readEvents = (home: string): AcceptanceEvent[] => {
  const path = join(home, "events.log")
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []
}

/** One real process the world started, registered so liveness and cleanup read the same file. */
export type ProcessRegistration = { pid: number; [key: string]: unknown }
const registrationPath = (home: string, section: string, key: string) => join(home, section, `${key}.json`)
export const registerProcess = (home: string, section: string, key: string, registration: ProcessRegistration): void => {
  mkdirSync(join(home, section), { recursive: true })
  writeFileSync(registrationPath(home, section, key), JSON.stringify(registration))
}
export const registeredProcess = (home: string, section: string, key: string): ProcessRegistration | undefined => {
  const path = registrationPath(home, section, key)
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined
}
