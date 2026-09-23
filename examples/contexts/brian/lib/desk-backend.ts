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

import { createHash } from "node:crypto"
import { lstat } from "node:fs/promises"
import { join } from "node:path"

import type { ActionProps, StationProps, Tend } from "tend"

import { opt } from "./decode"
import { parseGitStatus } from "./git-status"
import { caselessQuery, parseGitGrep, parseGrep } from "./grep-output"
import { createManagedCommandRunner, type ManagedCommandRunner } from "./managed-command"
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
  FilesGrepAnswer,
  FilesGrepInput,
  FilesIndexAnswer,
  FilesIndexInput,
  FilesListAnswer,
  FilesListInput,
  FilesStatusAnswer,
  FilesStatusInput,
  FilesSymbolsAnswer,
  FilesSymbolsInput,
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
    ctx: StationProps,
  ): Promise<DeskRoot | readonly DeskRoot[] | null> | DeskRoot | readonly DeskRoot[] | null
  /** Where the TypeScript server for a root lives, when it does. */
  typescriptFor?(root: DeskRoot): DeskTypeScript
  /** A cue changed: the owner redraws from `reveals(ctx)`. */
  cued?(ctx: StationProps): Promise<void>
  /** What runs git for `status`, `index` and `grep` — the managed runner
   *  over `tend` unless a harness hands its own. */
  commands?: ManagedCommandRunner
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

/** ISO stamps that only grow: the desk compares each with the last it saw,
 *  so two in one millisecond must still differ or the second would be silent. */
const strictlyLaterStamps = () => {
  let last = 0
  return { next: (): string => new Date((last = Math.max(Date.now(), last + 1))).toISOString() }
}

/** What a map keyed by session id still holds once the sessions that left
 *  the board are dropped from it. */
const keptFor = <V>(held: Map<string, V>, sessions: readonly { readonly id: string }[]): Record<string, V> => {
  const onBoard = new Set(sessions.map((session) => session.id))
  for (const id of held.keys()) if (!onBoard.has(id)) held.delete(id)
  return Object.fromEntries(held)
}

type Editor = { version: number; text: string; request: symbol; active: number }

/** The editors this backend serves, each at the version it last asked with
 *  (backend-contract.md, filesComplete): a lower version, or an equal one
 *  carrying different text, is stale; at most sixteen are kept, an idle one
 *  making room for a new one. */
const editorsOf = () => {
  const editors = new Map<string, Editor>()
  return {
    admit(key: string, version: number, text: string): { editor: Editor; request: symbol } {
      const previous = editors.get(key)
      if (previous && (version < previous.version || (version === previous.version && text !== previous.text))) throw new Error("Editor version is stale")
      if (!previous && editors.size >= 16) {
        const idle = [...editors].find(([, editor]) => editor.active === 0)
        if (!idle) throw new Error("Editor limit exceeded")
        editors.delete(idle[0])
      }
      const request = Symbol()
      const editor = previous ?? { version, text, request, active: 0 }
      Object.assign(editor, { version, text, request })
      editors.set(key, editor)
      return { editor, request }
    },
  }
}

/** git's own words for a root that is not a repository, whichever way it
 *  says them. Any other refusal is thrown as it came. */
const NOT_A_REPOSITORY = /not a git repository|fatal: this operation must be run in a work tree/i

/** An index rides one answer: this many bytes of paths, then `truncated`. */
const INDEX_BYTES = 600 * 1024
/** Folders a walk never enters: what an ignore file would say where there
 *  is none. */
const UNWALKED = new Set(["node_modules", ".git"])
const WALK_DEPTH = 12

/** Paths gathered up to a byte cap: `add` says whether there was room. */
const cappedPaths = (bytes: number) => {
  const paths: string[] = []
  let room = bytes
  let truncated = false
  return {
    paths,
    add(path: string): boolean {
      if (truncated || room - path.length - 1 < 0) {
        truncated = true
        return false
      }
      room -= path.length + 1
      paths.push(path)
      return true
    },
    get truncated() {
      return truncated
    },
  }
}

/** A command's refusal, in its own words. */
const refused = (what: string, ran: { exitCode: number; stderr: string }): Error =>
  new Error(`${what} exited with status ${ran.exitCode}. ${ran.stderr.trim().slice(0, 500)}`)

const isGiven = (point: number | undefined): point is number => point !== undefined

/** The lines a reveal points at: none, or all four corners — a cue with a
 *  corner missing is refused rather than guessed. */
const rangeOfReveal = (input: RevealInput): DeskReveal["range"] => {
  const points = [input.startLine, input.startColumn, input.endLine, input.endColumn]
  if (!points.some(isGiven)) return undefined
  if (!points.every(isGiven)) throw new Error("A reveal needs a complete range")
  return { start: { line: input.startLine!, column: input.startColumn! }, end: { line: input.endLine!, column: input.endColumn! } }
}

export function createDeskBackend(tend: Pick<Tend, "manage">, configuration: DeskBackendConfiguration) {
  /* One server per configuration, however many times the owner spells it. */
  const completions = new Map<string, ReturnType<typeof createTypeScriptCompletion>>()
  let serial = Promise.resolve()
  let queued = 0
  let nextDocumentVersion = 0
  const editors = editorsOf()
  const reveals = new Map<string, DeskReveal>()
  /* When an agent last said it moved a Worker's working tree (DK-12). Kept
     beside the cues because it is the same kind of fact: something the
     agent tells the desk, drawn per session, meaningless to Tend core. */
  const treesMoved = new Map<string, string>()
  const movedStamps = strictlyLaterStamps()
  const cueStamps = strictlyLaterStamps()
  const commands = configuration.commands ?? createManagedCommandRunner(tend)
  /* No optional locks: a poll must never hold the index against the
     person's own git in a terminal, which is exactly when it runs. */
  const git = (args: readonly string[], cwd: string, source: string) =>
    commands.run(["git", "--no-optional-locks", ...args], { cwd, timeoutMs: 15_000, source })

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

  /** The one language server for a root — started the first time anything
   *  asks, kept for the backend's life — or the LSP's own reason there is
   *  none. */
  const serverFor = (rootName: string, configured: Readonly<Record<string, string>>) => {
    const decided = completionOf({ name: rootName, label: rootName, absolutePath: configured[rootName]! })
    if (decided.configuration === undefined) throw new Error(decided.lsp.kind === "off" ? decided.lsp.reason : "No TypeScript language server is configured.")
    const key = JSON.stringify(decided.configuration)
    let server = completions.get(key)
    if (server === undefined) {
      server = createTypeScriptCompletion(tend, decided.configuration)
      completions.set(key, server)
    }
    return server
  }

  /** The roots a session may name, in the owner's order; null = none here. */
  const rootsOf = async (sessionId: string, ctx: StationProps): Promise<readonly DeskRoot[] | null> => {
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
      return keptFor(reveals, sessions)
    },
    /** When each Worker's tree was last said to have moved (DK-12), for the
     *  owner's draw. Dropped with the session, like a cue. */
    treesMoved(sessions: readonly { readonly id: string }[]): Record<string, string> {
      return keptFor(treesMoved, sessions)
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
    /** What git says about the root right now (branch, head, changes),
     *  under the same authority as a listing. A root that is no repository
     *  answers `none` with git's reason; a git that fails otherwise throws. */
    async status(input: FilesStatusInput, ctx: ActionProps): Promise<FilesStatusAnswer> {
      const configured = await authority({ ...input, path: "" }, ctx)
      const ran = await git(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"], configured[input.root]!, "desk.filesStatus")
      if (ran.exitCode !== 0) {
        if (NOT_A_REPOSITORY.test(ran.stderr)) return { kind: "none", reason: "Not a git repository." }
        throw refused("git status", ran)
      }
      const read = parseGitStatus(ran.stdout)
      /* Git lists which files changed, not what is in them: a file already
         changed and written again leaves the list as it was. Each one's
         size and mtime move the fingerprint instead. */
      const root = configured[input.root]!
      const stamps = await Promise.all(
        read.changes.map((change) => lstat(join(root, change.path), { bigint: true }).then((stat) => `${stat.size}:${stat.mtimeNs}`, () => "-")),
      )
      return answer({ ...read, fingerprint: createHash("sha256").update(read.fingerprint).update(stamps.join("\0")).digest("hex") })
    },
    /** Every file under the root, for finding by name (⌘P): what git
     *  tracks or has not ignored — a file deleted from the tree but still
     *  in the index is not on disk and is left out — or, outside a
     *  repository, a bounded walk of the folders through the same rooted
     *  lister every listing uses. */
    async index(input: FilesIndexInput, ctx: ActionProps): Promise<FilesIndexAnswer> {
      const configured = await authority({ ...input, path: "" }, ctx)
      const cwd = configured[input.root]!
      const [listed, deleted] = await Promise.all([
        git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd, "desk.filesIndex"),
        git(["ls-files", "-z", "--deleted"], cwd, "desk.filesIndex"),
      ])
      const gathered = cappedPaths(INDEX_BYTES)
      if (listed.exitCode === 0) {
        const gone = new Set(deleted.exitCode === 0 ? deleted.stdout.split("\0") : [])
        for (const path of listed.stdout.split("\0")) if (path.length > 0 && !gone.has(path) && !gathered.add(path)) break
        /* git prints the index's order, then the untracked: one order for
           one tree, whichever half a file is in. */
        return answer({ paths: gathered.paths.sort(), truncated: gathered.truncated, source: "git" })
      }
      if (!NOT_A_REPOSITORY.test(listed.stderr)) throw refused("git ls-files", listed)
      const roots = openRoots(configured)
      try {
        let cut = false
        const walk = (path: string, depth: number) => {
          const listing = roots.list({ root: input.root, path })
          if (listing.truncated) cut = true
          for (const entry of listing.entries) {
            const child = path === "" ? entry.name : `${path}/${entry.name}`
            if (entry.kind === "directory" && !UNWALKED.has(entry.name) && depth < WALK_DEPTH) walk(child, depth + 1)
            if (entry.kind === "file" && !gathered.add(child)) return
            if (gathered.truncated) return
          }
        }
        walk("", 0)
        return answer({ paths: gathered.paths, truncated: cut || gathered.truncated, source: "walk" })
      } finally {
        roots.close()
      }
    },
    /** The lines under the root holding `query` as plain text: git's grep
     *  over tracked and untracked files in a repository, grep -r outside
     *  one. Case matters only when the query has a capital. */
    async grep(input: FilesGrepInput, ctx: ActionProps): Promise<FilesGrepAnswer> {
      const configured = await authority({ ...input, path: "" }, ctx)
      boundedString(input.query, "Search query", 512)
      if (input.query.length === 0) return { hits: [], truncated: false }
      const cwd = configured[input.root]!
      const caseless = caselessQuery(input.query)
      const ran = await git(["grep", "-z", "-n", "-I", "--column", "--untracked", ...(caseless ? ["-i"] : []), "-F", "-e", input.query, "--"], cwd, "desk.filesGrep")
      /* git grep exits 1 for no match, with nothing on stderr. */
      if (ran.exitCode === 0 || (ran.exitCode === 1 && ran.stderr.trim().length === 0)) return answer(parseGitGrep(ran.stdout))
      if (!NOT_A_REPOSITORY.test(ran.stderr)) throw refused("git grep", ran)
      const plain = await commands.run(["grep", "-r", "-n", "-I", "--exclude-dir=node_modules", "--exclude-dir=.git", ...(caseless ? ["-i"] : []), "-F", "-e", input.query, "."], { cwd, timeoutMs: 15_000, source: "desk.filesGrep" })
      if (plain.exitCode > 1) throw refused("grep", plain)
      return answer(parseGrep(plain.stdout, input.query, caseless))
    },
    /** What the language server knows by that name across the workspace.
     *  Off, in the LSP's words, where completion is. */
    async symbols(input: FilesSymbolsInput, ctx: ActionProps): Promise<FilesSymbolsAnswer> {
      const configured = await authority({ ...input, path: input.anchorPath ?? "" }, ctx)
      boundedString(input.query, "Symbol query", 200)
      const server = serverFor(input.root, configured)
      return answer(await server.symbols(input.query, input.anchorPath === undefined ? undefined : { root: input.root, path: input.anchorPath }))
    },
    async save(input: FilesSaveInput, ctx: ActionProps): Promise<FilesSaveAnswer> {
      const configured = await authority(input, ctx)
      revision(input.expectedRevision)
      if (Buffer.byteLength(input.text, "utf8") > DRAFT_LIMIT) throw new Error(`Save byte limit is ${DRAFT_LIMIT / 1024} KiB.`)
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
      const server = serverFor(input.root, configured)
      boundedString(input.editorId, "Editor id", 128)
      const bytes = Buffer.from(input.text, "utf8")
      if (bytes.toString("utf8") !== input.text || bytes.length > DRAFT_LIMIT) throw new Error(`Completion needs valid UTF-8 within the ${DRAFT_LIMIT / 1024} KiB limit`)
      if (!input.editorId || !Number.isSafeInteger(input.version) || input.version < 1) throw new Error("Invalid editor version")
      if (queued >= 4) throw new Error("Completion queue is full")
      const { editor, request } = editors.admit(JSON.stringify([input.sessionId, input.editorId, input.root, input.path]), input.version, input.text)
      editor.active++
      queued++
      const run = async (): Promise<FilesCompleteAnswer> => {
        if (editor.request !== request) throw new Error("Completion is stale")
        // Browser versions are per editor; one real URI has one LSP version.
        const version = ++nextDocumentVersion
        const reply = await server.complete({ reference: { root: input.root, path: input.path }, version, text: input.text }, { line: input.line, column: input.column })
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
      const range = rangeOfReveal(input)
      if (range !== undefined) selectExcerpt(source, range)
      const at = cueStamps.next()
      reveals.set(sessionId, { root, path: input.path, at, by: "agent", ...opt("range", range), ...opt("note", input.note), ...opt("revision", input.revision) })
      await configuration.cued?.(ctx)
      return {
        kind: "file-cue",
        version: 1,
        sessionId,
        at,
        target: { machine, root, rootPath, path: input.path, ...opt("range", range) },
        observedRevision: source.revision,
        ...opt("revision", input.revision),
        ...opt("note", input.note),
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
      const at = movedStamps.next()
      treesMoved.set(sessionId, at)
      await configuration.cued?.(ctx)
      return { sessionId, at }
    },
  }
}

export type DeskBackend = ReturnType<typeof createDeskBackend>
