import { readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import {
  dirname,
  isAbsolute,
  join,
  normalize,
  resolve,
} from "node:path"
import { Effect } from "effect"
import { isSshHostAlias } from "./session"

const maximumConfigFiles = 64
const maximumConfigFileBytes = 256 * 1024

export class SshHostDiscoveryError {
  readonly _tag = "SshHostDiscoveryError"
  readonly message = "SSH hosts are unavailable."
}

export interface DiscoverSshHostsOptions {
  readonly configPath?: string
  readonly homeDirectory?: string
}

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : undefined

const tokenizeSshConfigLine = (line: string): string[] => {
  const tokens: string[] = []
  let current = ""
  let quote: "'" | '"' | undefined
  let escaped = false

  const finish = () => {
    if (current.length > 0) {
      tokens.push(current)
      current = ""
    }
  }

  for (const character of line) {
    if (escaped) {
      current += character
      escaped = false
      continue
    }
    if (character === "\\") {
      escaped = true
      continue
    }
    if (quote !== undefined) {
      if (character === quote) quote = undefined
      else current += character
      continue
    }
    if (character === "'" || character === '"') {
      quote = character
      continue
    }
    if (character === "#") break
    if (/\s/.test(character)) {
      finish()
      continue
    }
    current += character
  }
  if (escaped) current += "\\"
  finish()
  return tokens
}

const resolveIncludePattern = (
  pattern: string,
  includingConfig: string,
  homeDirectory: string,
): string => {
  const expanded = pattern
    .replaceAll("%d", homeDirectory)
    .replace(/^~(?=\/|$)/, homeDirectory)
  return normalize(
    isAbsolute(expanded)
      ? expanded
      : join(dirname(includingConfig), expanded),
  )
}

const expandIncludePattern = async (pattern: string): Promise<string[]> => {
  if (!/[*?\[]/.test(pattern)) return [pattern]
  const matches: string[] = []
  const glob = new Bun.Glob(pattern.slice(1))
  for await (const match of glob.scan({
    absolute: true,
    cwd: "/",
    dot: true,
    followSymlinks: true,
    onlyFiles: true,
  })) {
    matches.push(match)
  }
  return matches.sort((left, right) => left.localeCompare(right))
}

const discover = async ({
  configPath,
  homeDirectory,
}: Required<DiscoverSshHostsOptions>): Promise<string[]> => {
  const hosts = new Set<string>()
  const visited = new Set<string>()

  const visit = async (path: string, required: boolean): Promise<void> => {
    const normalizedPath = normalize(path)
    if (visited.has(normalizedPath)) return
    if (visited.size >= maximumConfigFiles) {
      throw new SshHostDiscoveryError()
    }
    visited.add(normalizedPath)

    let source: string
    try {
      const metadata = await stat(normalizedPath)
      if (
        !metadata.isFile() ||
        metadata.size > maximumConfigFileBytes
      ) {
        throw new SshHostDiscoveryError()
      }
      source = await readFile(normalizedPath, "utf8")
    } catch (error) {
      if (!required || errorCode(error) === "ENOENT") return
      throw error
    }

    for (const line of source.split(/\r?\n/)) {
      const [keyword, ...values] = tokenizeSshConfigLine(line)
      if (keyword === undefined) continue
      if (keyword.toLowerCase() === "host") {
        for (const value of values) {
          if (isSshHostAlias(value)) hosts.add(value)
        }
        continue
      }
      if (keyword.toLowerCase() !== "include") continue
      for (const value of values) {
        const pattern = resolveIncludePattern(
          value,
          normalizedPath,
          homeDirectory,
        )
        const includedPaths = await expandIncludePattern(pattern).catch(
          () => [],
        )
        for (const includedPath of includedPaths) {
          await visit(includedPath, false)
        }
      }
    }
  }

  await visit(configPath, true)
  return Array.from(hosts).sort((left, right) =>
    left.localeCompare(right),
  )
}

export const discoverSshHosts = (
  options: DiscoverSshHostsOptions = {},
) => {
  const homeDirectory = options.homeDirectory ?? homedir()
  return Effect.tryPromise({
    try: () =>
      discover({
        configPath: resolve(
          options.configPath ?? join(homeDirectory, ".ssh", "config"),
        ),
        homeDirectory,
      }),
    catch: () => new SshHostDiscoveryError(),
  })
}
