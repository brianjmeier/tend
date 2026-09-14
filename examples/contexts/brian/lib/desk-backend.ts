/**
 * The pairing file backend, root-agnostic (docs/pairing-on-workers.md).
 *
 * The shipped example's backend moved here and asked one question of its
 * owner instead of a configured list: `rootFor(sessionId, ctx)` — a Worker's
 * managed clone or shared checkout, or `null` for a session with no
 * workspace here. Everything else is the same policy
 * as before: public context/session facts for authority, the copy-owned
 * file-authoring helpers for the disk, revision-checked saves, one cue per
 * session set by that session's own agent, and completion through a
 * TypeScript server configured per root (`typescriptFor`).
 *
 * Authority is the context's, not `'local'` literally: the session must be
 * on this context's board AND stand on this activation’s canonical execution machine —
 * Workers on the devbox read the devbox's files, the Mac's read the Mac's.
 * The platform guard is the helper's own `isVerifiedPlatform` (Darwin arm64
 * and Linux x64); completion additionally refuses where owned process-group
 * retirement is unproven (Linux today), with the helper's reason, and the
 * files stay usable there.
 *
 * The backend draws nothing itself: the owner folds `filesEntry(root)` and
 * `reveals(ctx)` into its own draw and is told (`cued`) when a cue changes.
 */

import type { ActionProps, ContextProps, Tend } from "tend"

import { openRoots, DRAFT_LIMIT, isVerifiedPlatform, UNVERIFIED_PLATFORM } from "./file-authoring/rooted-read"
import { readReference, selectExcerpt } from "./file-authoring/file-reference"
import {
  createTypeScriptCompletion,
  isProvenProcessGroupPlatform,
  UNPROVEN_PROCESS_GROUP,
  type TypeScriptConfiguration,
} from "./file-authoring/typescript-completion"
import type {
  FilesCompleteAnswer,
  FilesCompleteInput,
  FilesListAnswer,
  FilesListInput,
  FilesReadAnswer,
  FilesReadInput,
  FilesSaveAnswer,
  FilesSaveInput,
  FileCueReceipt,
  DeskFiles,
  DeskLsp,
  DeskReveal,
} from "./desk-types"

/** A root the owner answers for a session: the key every action takes, the
 *  word people see, and where it is on this context's machine. */
export type DeskRoot = { readonly name: string; readonly label: string; readonly absolutePath: string }

/** What the owner says about completion for one root: a configuration to
 *  run a server with, or the reason there is none (printed, never pretended). */
export type DeskTypeScript = { readonly configuration: TypeScriptConfiguration } | { readonly reason: string }

export type DeskBackendConfiguration = {
  /** The session's root, or `null` when it has none here. The preview's
   *  static roots are the one case that answers several: the first is the
   *  session's own, the rest are what its tree may switch to. A refusal
   *  with a reason of the owner's is thrown here (a foreign checkout). */
  rootFor(
    sessionId: string,
    ctx: ContextProps,
  ): Promise<DeskRoot | readonly DeskRoot[] | null> | DeskRoot | readonly DeskRoot[] | null
  /** Where the TypeScript server for a root lives, when it does. */
  typescriptFor?(root: DeskRoot): DeskTypeScript
  /** A cue changed: the owner redraws from `reveals(ctx)`. */
  cued?(ctx: ContextProps): Promise<void>
}

export type RevealInput = {
  /** Absent: the caller's own root (a Worker's one workspace). */
  root?: string
  path: string
  note?: string
  revision?: string
  startLine?: number
  startColumn?: number
  endLine?: number
  endColumn?: number
}

export const NO_WORKSPACE = "This Worker has no workspace yet."
const NO_SESSION = "The session is not on this context’s board"

const boundedString = (value: string, label: string, maximum: number) => {
  if (typeof value !== "string" || Buffer.byteLength(value) > maximum || value.includes("\0")) throw new Error(`${label} limit exceeded`)
}
const revision = (value: string) => {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error("Invalid source revision")
}
const answer = <A>(value: A): A => {
  if (Buffer.byteLength(JSON.stringify(value)) > 900 * 1024) throw new Error("File reply byte limit exceeded")
  return value
}
const off = (reason: string): DeskLsp => ({ kind: "off", reason })

export function createDeskBackend(tend: Pick<Tend, "manage">, configuration: DeskBackendConfiguration) {
  /* One server per configuration, however many times the owner spells it. */
  const completions = new Map<string, ReturnType<typeof createTypeScriptCompletion>>()
  let serial = Promise.resolve()
  let queued = 0
  let nextDocumentVersion = 0
  const editors = new Map<string, { version: number; text: string; request: symbol; active: number }>()
  const reveals = new Map<string, DeskReveal>()
  /* When an agent last said it moved a Worker's working tree (DK-12). Kept
     beside the cues because it is the same kind of fact: something the
     agent tells the desk, drawn per session, meaningless to Tend core. */
  const treesMoved = new Map<string, string>()
  let movedTime = 0
  let cueTime = 0

  /** Completion for one root, decided in the order the proofs stack: a
   *  configured server, on a platform whose file ABI is verified, whose
   *  process-group retirement is proven. */
  const completionOf = (root: DeskRoot): { lsp: DeskLsp; configuration?: TypeScriptConfiguration } => {
    if (configuration.typescriptFor === undefined) return { lsp: off("No TypeScript language server is configured.") }
    const decided = configuration.typescriptFor(root)
    if ("reason" in decided) return { lsp: off(decided.reason) }
    if (!isVerifiedPlatform()) return { lsp: off(UNVERIFIED_PLATFORM) }
    if (!isProvenProcessGroupPlatform()) return { lsp: off(UNPROVEN_PROCESS_GROUP) }
    if (decided.configuration.roots[root.name] !== root.absolutePath) return { lsp: off("The TypeScript configuration does not name this root.") }
    return { lsp: { kind: "on" }, configuration: decided.configuration }
  }

  /** The roots a session may name, in the owner's order; null = none here. */
  const rootsOf = async (sessionId: string, ctx: ContextProps): Promise<readonly DeskRoot[] | null> => {
    const answered = await configuration.rootFor(sessionId, ctx)
    if (answered === null) return null
    const roots = Array.isArray(answered) ? (answered as readonly DeskRoot[]) : [answered as DeskRoot]
    if (roots.length === 0) return null
    const seen = new Set<string>()
    for (const root of roots) {
      boundedString(root.name, "Root name", 64)
      if (!root.name || seen.has(root.name)) throw new Error("Configure distinct named roots")
      seen.add(root.name)
    }
    return roots
  }

  /** The stable half of the one authority rule, checked before asking the
   * owner for any workspace mapping. */
  const sessionAuthority = (input: { sessionId: string; machine?: string; path: string }, ctx: ActionProps): string => {
    const machineId = ctx.machine
    if (typeof machineId !== "string" || machineId.length === 0) throw new Error("The context’s execution machine is unavailable")
    boundedString(input.sessionId, "Session id", 128)
    const session = ctx.sessions.find((candidate) => candidate.id === input.sessionId)
    if (!session) throw new Error(NO_SESSION)
    if (session.machine !== machineId || (input.machine !== undefined && input.machine !== session.machine)) {
      throw new Error(`The file machine does not match this context’s machine (${machineId})`)
    }
    boundedString(input.path, "Relative path", 1024)
    return machineId
  }

  const configuredFor = (rootName: string, roots: readonly DeskRoot[] | null): Record<string, string> => {
    boundedString(rootName, "Root name", 64)
    if (roots === null) throw new Error(NO_WORKSPACE)
    if (!roots.some((root) => root.name === rootName)) throw new Error("The file root is not this session’s")
    const configured: Record<string, string> = Object.create(null)
    for (const root of roots) configured[root.name] = root.absolutePath
    return configured
  }

  /** The one authority rule: on this board, on this machine, a root this
   *  session has. Answers the roots to open. */
  const authority = async (input: FilesListInput & { machine?: string }, ctx: ActionProps): Promise<Record<string, string>> => {
    sessionAuthority(input, ctx)
    return configuredFor(input.root, await rootsOf(input.sessionId, ctx))
  }

  const canonicalRootPath = (path: string): string => `/${path.split("/").filter(Boolean).join("/")}`

  const readConfigured = (input: FilesReadInput, configured: Readonly<Record<string, string>>): { source: FilesReadAnswer; rootPath: string } => {
    if (input.expectedRootPath !== undefined) boundedString(input.expectedRootPath, "Expected root path", 4096)
    if (input.expectedRevision !== undefined) revision(input.expectedRevision)
    const roots = openRoots(configured)
    try {
      const rootPath = canonicalRootPath(configured[input.root]!)
      if (input.expectedRootPath !== undefined && input.expectedRootPath !== rootPath) throw new Error("The file root mapping changed")
      const source = answer(readReference(roots, input))
      if (input.expectedRevision !== undefined && input.expectedRevision !== source.revision) throw new Error("The file source revision changed")
      return { source, rootPath }
    } finally {
      roots.close()
    }
  }

  const read = async (input: FilesReadInput, ctx: ActionProps): Promise<FilesReadAnswer> => {
    const configured = await authority(input, ctx)
    return readConfigured(input, configured).source
  }

  return {
    /** The draw's entry for a session standing on `root`. */
    filesEntry(root: DeskRoot): DeskFiles {
      return { root: root.name, label: root.label, lsp: completionOf(root).lsp }
    },
    /** The cues still standing, for the sessions still on the board. */
    reveals(sessions: readonly { readonly id: string }[]): Record<string, DeskReveal> {
      for (const id of reveals.keys()) if (!sessions.some((session) => session.id === id)) reveals.delete(id)
      return Object.fromEntries(reveals)
    },
    /** When each Worker's tree was last said to have moved (DK-12), for the
     *  owner's draw. Dropped with the session, like a cue. */
    treesMoved(sessions: readonly { readonly id: string }[]): Record<string, string> {
      for (const id of treesMoved.keys()) if (!sessions.some((session) => session.id === id)) treesMoved.delete(id)
      return Object.fromEntries(treesMoved)
    },
    async list(input: FilesListInput, ctx: ActionProps): Promise<FilesListAnswer> {
      const configured = await authority(input, ctx)
      const roots = openRoots(configured)
      try {
        return { root: input.root, path: input.path, ...roots.list(input) }
      } finally {
        roots.close()
      }
    },
    read,
    async save(input: FilesSaveInput, ctx: ActionProps): Promise<FilesSaveAnswer> {
      const configured = await authority(input, ctx)
      revision(input.expectedRevision)
      if (Buffer.byteLength(input.text, "utf8") > DRAFT_LIMIT) throw new Error("Save byte limit is 8 KiB.")
      const roots = openRoots(configured)
      try {
        try {
          return { kind: "saved", ...roots.save(input, input.expectedRevision, input.text) }
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "Source revision is stale") throw error
          return answer({ kind: "conflict", saved: readReference(roots, input) })
        }
      } finally {
        roots.close()
      }
    },
    async complete(input: FilesCompleteInput, ctx: ActionProps): Promise<FilesCompleteAnswer> {
      const configured = await authority(input, ctx)
      const root = { name: input.root, label: input.root, absolutePath: configured[input.root]! }
      const decided = completionOf(root)
      if (decided.configuration === undefined) throw new Error(decided.lsp.kind === "off" ? decided.lsp.reason : "No TypeScript language server is configured.")
      const lsp = decided.configuration
      boundedString(input.editorId, "Editor id", 128)
      const bytes = Buffer.from(input.text, "utf8")
      if (bytes.toString("utf8") !== input.text || bytes.length > DRAFT_LIMIT) throw new Error("Completion needs valid UTF-8 within the 8 KiB limit")
      if (!input.editorId || !Number.isSafeInteger(input.version) || input.version < 1) throw new Error("Invalid editor version")
      if (queued >= 4) throw new Error("Completion queue is full")
      const key = JSON.stringify([input.sessionId, input.editorId, input.root, input.path])
      const previous = editors.get(key)
      if (previous && (input.version < previous.version || (input.version === previous.version && input.text !== previous.text))) throw new Error("Editor version is stale")
      if (!previous && editors.size >= 16) {
        const idle = [...editors].find(([, record]) => record.active === 0)
        if (!idle) throw new Error("Editor limit exceeded")
        editors.delete(idle[0])
      }
      const request = Symbol()
      const editor = previous ?? { version: input.version, text: input.text, request, active: 0 }
      Object.assign(editor, { version: input.version, text: input.text, request })
      editors.set(key, editor)
      editor.active++
      queued++
      const run = async (): Promise<FilesCompleteAnswer> => {
        if (editor.request !== request) throw new Error("Completion is stale")
        const serverKey = JSON.stringify(lsp)
        let completion = completions.get(serverKey)
        if (completion === undefined) {
          completion = createTypeScriptCompletion(tend, lsp)
          completions.set(serverKey, completion)
        }
        // Browser versions are per editor; one real URI has one LSP version.
        const version = ++nextDocumentVersion
        const reply = await completion.complete({ reference: { root: input.root, path: input.path }, version, text: input.text }, { line: input.line, column: input.column })
        if (editor.request !== request) throw new Error("Completion is stale")
        return { version: input.version, items: reply.items }
      }
      const result = serial.then(run).finally(() => {
        editor.active--
        queued--
      })
      serial = result.then(
        () => {},
        () => {},
      )
      return result
    },
    /** The agent's cue for its own session — never another's: the session
     *  is the caller's, whatever the input says. */
    async reveal(input: RevealInput, ctx: ActionProps): Promise<FileCueReceipt> {
      if (ctx.caller.kind !== "agent") throw new Error("A reveal is the agent’s cue.")
      const sessionId = ctx.caller.sessionId
      const machine = sessionAuthority({ sessionId, machine: ctx.machine, path: input.path }, ctx)
      const available = await rootsOf(sessionId, ctx)
      if (available === null) throw new Error(NO_WORKSPACE)
      const root = input.root ?? available[0]!.name
      const configured = configuredFor(root, available)
      const file: FilesReadInput = { root, path: input.path, sessionId, machine }
      const { source, rootPath } = readConfigured(file, configured)
      if (input.revision !== undefined) revision(input.revision)
      if (input.note !== undefined) boundedString(input.note, "Reveal note", 2048)
      const points = [input.startLine, input.startColumn, input.endLine, input.endColumn]
      let range: DeskReveal["range"]
      if (points.some((point) => point !== undefined)) {
        if (points.some((point) => point === undefined)) throw new Error("A reveal needs a complete range")
        range = { start: { line: input.startLine!, column: input.startColumn! }, end: { line: input.endLine!, column: input.endColumn! } }
        selectExcerpt(source, range)
      }
      const at = new Date((cueTime = Math.max(Date.now(), cueTime + 1))).toISOString()
      reveals.set(sessionId, {
        root,
        path: input.path,
        at,
        by: "agent",
        ...(range ? { range } : {}),
        ...(input.note === undefined ? {} : { note: input.note }),
        ...(input.revision === undefined ? {} : { revision: input.revision }),
      })
      await configuration.cued?.(ctx)
      return {
        kind: "file-cue",
        version: 1,
        sessionId,
        at,
        target: { machine, root, rootPath, path: input.path, ...(range ? { range } : {}) },
        observedRevision: source.revision,
        ...(input.revision === undefined ? {} : { revision: input.revision }),
        ...(input.note === undefined ? {} : { note: input.note }),
      }
    },

    /** The agent says it moved its own working tree (DK-12) — a checkout,
     *  most often, after a card it drew turned out to name something not on
     *  disk. Tend watches no filesystem, so this word is the only way the
     *  desk hears about it: the file tree lists its folders again and the
     *  cards it had written off are given back their chance.
     *
     *  It reads nothing and changes nothing. Only the agent's own session
     *  can be said to have moved, exactly as only its own can be cued. */
    async moved(ctx: ActionProps): Promise<{ sessionId: string; at: string }> {
      if (ctx.caller.kind !== "agent") throw new Error("Only an agent says its own tree moved.")
      const sessionId = ctx.caller.sessionId
      /* Strictly increasing, like the cue's: the desk compares this value
         with the last one it saw, so two moves in one millisecond must
         still differ or the second would be silent. */
      const at = new Date((movedTime = Math.max(Date.now(), movedTime + 1))).toISOString()
      treesMoved.set(sessionId, at)
      await configuration.cued?.(ctx)
      return { sessionId, at }
    },
  }
}

export type DeskBackend = ReturnType<typeof createDeskBackend>
