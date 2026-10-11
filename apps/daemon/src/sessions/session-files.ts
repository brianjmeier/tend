import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { isAbsolute, join, relative, resolve, sep } from "node:path"

import { speakably } from "../../../../packages/protocol/src/errors"
import {
  SESSION_FILE_TEXT_MAX_BYTES,
  SESSION_FOLDER_ENTRIES_MAX,
  type SessionFileReading,
  type SessionFileStamp,
  type SessionFolderEntry,
  type SessionFolderListing,
} from "../../../../packages/protocol/src/session-files"

type Facts = { readonly kind: "folder" | "file" | "other"; readonly size: number; readonly modifiedMs: number }

export type SessionFilesIo = {
  /** The path with every link followed; null when nothing is there. */
  realpath(path: string): Promise<string | null>
  /** Facts about what the path names, links followed; null when nothing is there. */
  stat(path: string): Promise<Facts | null>
  readdir(path: string): Promise<readonly { readonly name: string; readonly kind: "folder" | "file" | "link" | "other" }[]>
  readFile(path: string): Promise<Uint8Array>
}

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")

const kindOfNode = (node: { isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean }): "folder" | "file" | "link" | "other" => {
  if (node.isDirectory()) return "folder"
  if (node.isFile()) return "file"
  if (node.isSymbolicLink()) return "link"
  return "other"
}

const factsKindOf = (node: { isDirectory(): boolean; isFile(): boolean }): Facts["kind"] => {
  if (node.isDirectory()) return "folder"
  if (node.isFile()) return "file"
  return "other"
}

export const nodeSessionFilesIo: SessionFilesIo = {
  realpath: (path) => realpath(path).catch((error: unknown) => {
    if (isMissing(error)) return null
    throw error
  }),
  stat: (path) => stat(path).then(
    (facts): Facts => ({ kind: factsKindOf(facts), size: facts.size, modifiedMs: Math.floor(facts.mtimeMs) }),
    (error: unknown) => {
      if (isMissing(error)) return null
      throw error
    },
  ),
  readdir: async (path) => (await readdir(path, { withFileTypes: true })).map((entry) => ({ name: entry.name, kind: kindOfNode(entry) })),
  readFile: (path) => readFile(path),
}

export type SessionFiles = {
  list(sessionId: string, path: string): Promise<SessionFolderListing>
  read(sessionId: string, path: string, known: SessionFileStamp | null): Promise<SessionFileReading>
  /** What a path in the working folder names, without reading it. */
  kindOf(sessionId: string, path: string): Promise<"file" | "folder" | "missing">
}

const HIDDEN = new Set([".git"])
const BINARY_SNIFF_BYTES = 8000

const KIND_RANK = { folder: 0, file: 1 } as const

const byFolderThenName = (a: SessionFolderEntry, b: SessionFolderEntry): number =>
  KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true })

const textOf = (bytes: Uint8Array): string | null => {
  if (bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) return null
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Reads a session's working folder for the person: listings and file
 *  contents under that folder, never outside it, links included. */
export const createSessionFiles = (options: {
  readonly io: SessionFilesIo
  /** The session's working folder on this machine; null when this daemon
   *  holds no such session. */
  readonly folderOf: (sessionId: string) => string | null
}): SessionFiles => {
  const { io } = options

  const relativeOf = (path: string): string => {
    if (isAbsolute(path)) speakably(`"${path}" names a place outside the session's working folder.`)
    const parts = path.split("/").filter((part) => part !== "" && part !== ".")
    if (parts.includes("..")) speakably(`"${path}" names a place outside the session's working folder.`)
    return parts.join("/")
  }

  const rootOf = async (sessionId: string): Promise<string> => {
    const folder = options.folderOf(sessionId)
    if (folder === null) speakably(`The session "${sessionId}" is not held on this machine.`)
    const root = await io.realpath(folder)
    if (root === null) speakably(`The session's working folder ${folder} is gone.`)
    return root
  }

  /** The real place `path` names, or null when nothing is there; refused
   *  when a link leads out of the working folder. */
  const placeOf = async (root: string, path: string): Promise<string | null> => {
    const real = await io.realpath(join(root, path))
    if (real === null) return null
    const inside = relative(root, real)
    if (inside.startsWith(`..${sep}`) || inside === ".." || isAbsolute(inside)) {
      speakably(`"${path}" leads outside the session's working folder.`)
    }
    return real
  }

  const kindOf = async (place: string, entry: { readonly name: string; readonly kind: "folder" | "file" | "link" | "other" }): Promise<"folder" | "file" | null> => {
    if (entry.kind === "folder" || entry.kind === "file") return entry.kind
    if (entry.kind === "other") return null
    const facts = await io.stat(join(place, entry.name))
    return facts === null || facts.kind === "other" ? null : facts.kind
  }

  return {
    list: async (sessionId, asked) => {
      const root = await rootOf(sessionId)
      const path = relativeOf(asked)
      const place = await placeOf(root, path)
      const facts = place === null ? null : await io.stat(place)
      if (place === null || facts === null || facts.kind !== "folder") return { kind: "missing", root, path }
      const named = (await io.readdir(place)).filter((entry) => !HIDDEN.has(entry.name))
      const kinds = await Promise.all(named.map((entry) => kindOf(place, entry)))
      const entries = named
        .flatMap((entry, index) => {
          const kind = kinds[index]
          return kind === null || kind === undefined ? [] : [{ name: entry.name, kind }]
        })
        .sort(byFolderThenName)
      return { kind: "folder", root, path, entries: entries.slice(0, SESSION_FOLDER_ENTRIES_MAX), omitted: Math.max(0, entries.length - SESSION_FOLDER_ENTRIES_MAX) }
    },
    kindOf: async (sessionId, asked) => {
      const root = await rootOf(sessionId)
      const place = await placeOf(root, relativeOf(asked))
      const facts = place === null ? null : await io.stat(place)
      return facts === null || facts.kind === "other" ? "missing" : facts.kind
    },
    read: async (sessionId, asked, known) => {
      const root = await rootOf(sessionId)
      const path = relativeOf(asked)
      const place = await placeOf(root, path)
      const facts = place === null ? null : await io.stat(place)
      if (place === null || facts === null) return { kind: "missing", root, path }
      if (facts.kind !== "file") speakably(`"${path}" is not a file.`)
      const stamp = { size: facts.size, modifiedMs: facts.modifiedMs }
      if (known !== null && known.size === stamp.size && known.modifiedMs === stamp.modifiedMs) return { kind: "unchanged", root, path }
      if (facts.size > SESSION_FILE_TEXT_MAX_BYTES) return { kind: "large", root, path, stamp }
      const text = textOf(await io.readFile(place))
      return text === null ? { kind: "binary", root, path, stamp } : { kind: "text", root, path, text, stamp }
    },
  }
}

/** The working folder of a session as the conversation launched it: the
 *  recorded folder resolved against the daemon's own. */
export const launchedFolderOf = (sessions: { launchFolderOf(sessionId: string): string | null | undefined }, daemonFolder: string) =>
  (sessionId: string): string | null => {
    const folder = sessions.launchFolderOf(sessionId)
    return folder === undefined ? null : resolve(daemonFolder, folder ?? ".")
  }
