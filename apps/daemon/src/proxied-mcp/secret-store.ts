import { mkdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { writeOwnerFile } from "../state/owner-file"

/** Where the daemon keeps a proxied server's sign-in on this machine. */
export type SecretStore = {
  read(key: string): Promise<string | undefined>
  write(key: string, value: string): Promise<void>
  remove(key: string): Promise<void>
}

export const PROXIED_SECRET_SERVICE = "dev.michiadas.tend.proxied-mcp"

const fileNameOf = (key: string): string => Buffer.from(key, "utf8").toString("hex")

export const openSecretFiles = (directory: string): SecretStore => ({
  read: async (key) => {
    try {
      return await readFile(join(directory, fileNameOf(key)), "utf8")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
      throw error
    }
  },
  write: async (key, value) => {
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await writeOwnerFile(join(directory, fileNameOf(key)), value, 0o600)
  },
  remove: async (key) => {
    await rm(join(directory, fileNameOf(key)), { force: true })
  },
})

export type SecurityRun = (argv: readonly string[], stdin: string) => Promise<{ readonly exitCode: number; readonly stdout: string }>

const KEYCHAIN_ITEM_MISSING = 44

/** The macOS login keychain through `security`; a value travels on stdin as
 *  hex, never in an argument list another process could read. */
export const openMacKeychain = (run: SecurityRun): SecretStore => {
  const refused = (verb: string, exitCode: number): never => {
    throw new Error(`The keychain refused to ${verb} a proxied MCP sign-in (security exited ${String(exitCode)}).`)
  }
  const read = async (key: string): Promise<string | undefined> => {
    const answer = await run(["security", "find-generic-password", "-s", PROXIED_SECRET_SERVICE, "-a", key, "-w"], "")
    if (answer.exitCode === KEYCHAIN_ITEM_MISSING) return undefined
    if (answer.exitCode !== 0) return refused("read", answer.exitCode)
    return Buffer.from(answer.stdout.trim(), "hex").toString("utf8")
  }
  return {
    read,
    write: async (key, value) => {
      const hex = Buffer.from(value, "utf8").toString("hex")
      const answer = await run(["security", "-i"], `add-generic-password -U -s ${PROXIED_SECRET_SERVICE} -a ${key} -w ${hex}\n`)
      if (answer.exitCode !== 0 || await read(key) !== value) refused("keep", answer.exitCode)
    },
    remove: async (key) => {
      const answer = await run(["security", "delete-generic-password", "-s", PROXIED_SECRET_SERVICE, "-a", key], "")
      if (answer.exitCode !== 0 && answer.exitCode !== KEYCHAIN_ITEM_MISSING) refused("forget", answer.exitCode)
    },
  }
}

export const runSecurity: SecurityRun = async (argv, stdin) => {
  const child = Bun.spawn([...argv], { stdin: new Blob([stdin]), stdout: "pipe", stderr: "ignore" })
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited])
  return { exitCode, stdout }
}
