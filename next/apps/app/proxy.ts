import { isAbsolute } from "node:path"

export type Daemon = { readonly kind: "ready"; readonly socket: string; readonly credential: string } | { readonly kind: "refused"; readonly why: string }

export const SOCKET = "TEND_NEXT_SOCKET"

export const CREDENTIAL = "TEND_NEXT_CREDENTIAL"

const problemOf = (name: string, value: string | undefined): string | null => {
  if (value === undefined || value.length === 0) return `${name} is not set; give the absolute path of the daemon's ${name === SOCKET ? "socket" : "app credential file"}`
  if (!isAbsolute(value)) return `${name} must be an absolute path, not ${value}`
  return null
}

export const daemonOf = (env: Readonly<Record<string, string | undefined>>): Daemon => {
  const socket = env[SOCKET]
  const credential = env[CREDENTIAL]
  const problems = [problemOf(SOCKET, socket), problemOf(CREDENTIAL, credential)].filter((problem): problem is string => problem !== null)
  if (problems.length > 0) return { kind: "refused", why: problems.join("\n") }
  return { kind: "ready", socket: socket!, credential: credential! }
}

export const bearerOf = (credential: string): string => `Bearer ${credential.trim()}`
