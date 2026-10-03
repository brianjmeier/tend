import type { ActionProps, StationProps, Tend } from 'tend'
import { openRoots, DRAFT_LIMIT, isVerifiedPlatform } from '../../file-authoring/rooted-read'
import { readReference, selectExcerpt } from '../../file-authoring/file-reference'
import { createTypeScriptCompletion, isProvenProcessGroupPlatform, UNPROVEN_PROCESS_GROUP, type TypeScriptConfiguration } from '../../file-authoring/typescript-completion'
import type { FilesListInput, FilesReadInput, FilesReadAnswer, FilesSaveInput, FilesSaveAnswer, FilesCompleteInput, FilesCompleteAnswer, FilesDraw, FilesCard, FilesReveal } from './types'

export type FilesConfiguration = {
  now: () => number
  roots: readonly { name: string; label: string; absolutePath: string }[]
  typescript?: TypeScriptConfiguration
}
export type RevealInput = {
  root: string; path: string; note?: string; revision?: string
  startLine?: number; startColumn?: number; endLine?: number; endColumn?: number
}
const boundedString = (value: string, label: string, maximum: number) => {
  if (typeof value !== 'string' || Buffer.byteLength(value) > maximum || value.includes('\0')) throw new Error(`${label} limit exceeded`)
}
const revision = (value: string) => {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error('Invalid source revision')
}
const answer = <A>(value: A): A => {
  if (Buffer.byteLength(JSON.stringify(value)) > 900 * 1024) throw new Error('File reply byte limit exceeded')
  return value
}

/** Local authored policy, using public station/session facts and explicit roots. */
export function createFilesBackend(configuration: FilesConfiguration) {
  // One predicate with the file helper: Darwin arm64 and Linux x64 both have
  // an executed libc proof; every other pair, Linux arm64 included, refuses.
  if (!isVerifiedPlatform()) throw new Error('These file actions require a verified local platform: Darwin arm64 or Linux x64.')
  const configured: Record<string, string> = Object.create(null)
  for (const root of configuration.roots) {
    boundedString(root.name, 'Root name', 64)
    if (!root.name || Object.hasOwn(configured, root.name)) throw new Error('Configure distinct named roots')
    configured[root.name] = root.absolutePath
  }
  const lsp = configuration.typescript
  // Files are enabled by the libc proof above; completion additionally owns a
  // detached process group, whose retirement is proven on fewer platforms. The
  // file capability stays available where completion is refused.
  if (lsp && !isProvenProcessGroupPlatform()) throw new Error(UNPROVEN_PROCESS_GROUP)
  if (lsp && (lsp.roots[lsp.root] !== configured[lsp.root] || Object.entries(lsp.roots).some(([name, path]) => configured[name] !== path))) throw new Error('TypeScript roots must match configured file roots')
  let completion: ReturnType<typeof createTypeScriptCompletion> | undefined
  let serial = Promise.resolve()
  let queued = 0
  let nextDocumentVersion = 0
  const editors = new Map<string, { version: number; text: string; request: symbol; active: number }>()
  const reveals = new Map<string, FilesReveal>()
  let cueTime = 0
  // Authority is this activation's canonical machine (hosting passes it as
  // ctx.machine), never a local literal: hosted on a remote daemon, the same
  // source answers for that daemon's sessions and that daemon's files.
  const authority = (input: FilesListInput & { machine?: string }, ctx: ActionProps) => {
    const machineId = ctx.machine
    if (typeof machineId !== 'string' || machineId.length === 0) throw new Error('The station’s execution machine is unavailable')
    boundedString(input.sessionId, 'Session id', 128)
    const session = ctx.sessions.find(session => session.id === input.sessionId)
    if (!session) throw new Error('The session is not on this station’s board')
    if (session.machine !== machineId || input.machine !== undefined && input.machine !== session.machine) throw new Error(`The file machine does not match this station’s machine (${machineId})`)
    boundedString(input.root, 'Root name', 64); boundedString(input.path, 'Relative path', 1024)
    if (!Object.hasOwn(configured, input.root)) throw new Error('The file root is not configured')
  }
  const read = (input: FilesReadInput, ctx: ActionProps): FilesReadAnswer => {
    authority(input, ctx)
    const roots = openRoots(configured)
    try { return answer(readReference(roots, input)) } finally { roots.close() }
  }
  const draw = async (tend: Pick<Tend<FilesDraw, FilesCard>, 'draw'>, ctx: StationProps) => {
    for (const id of reveals.keys()) if (!ctx.sessions.some(session => session.id === id)) reveals.delete(id)
    await tend.draw({
      roots: configuration.roots.map(({ name, label }) => ({ name, label })),
      lsp: lsp ? { kind: 'on' } : { kind: 'off', reason: 'No TypeScript language server is configured.' },
      reveal: Object.fromEntries(reveals),
    })
  }
  return {
    draw,
    list(input: FilesListInput, ctx: ActionProps) {
      authority(input, ctx)
      const roots = openRoots(configured)
      try { return { root: input.root, path: input.path, ...roots.list(input) } } finally { roots.close() }
    },
    read,
    save(input: FilesSaveInput, ctx: ActionProps): FilesSaveAnswer {
      authority(input, ctx); revision(input.expectedRevision)
      if (Buffer.byteLength(input.text, 'utf8') > DRAFT_LIMIT) throw new Error('Save byte limit is 8 KiB.')
      const roots = openRoots(configured)
      try {
        try { return { kind: 'saved', ...roots.save(input, input.expectedRevision, input.text) } }
        catch (error) {
          if (!(error instanceof Error) || error.message !== 'Source revision is stale') throw error
          return answer({ kind: 'conflict', saved: readReference(roots, input) })
        }
      } finally { roots.close() }
    },
    async complete(tend: Pick<Tend, 'manage'>, input: FilesCompleteInput, ctx: ActionProps): Promise<FilesCompleteAnswer> {
      authority(input, ctx)
      if (!lsp) throw new Error('No TypeScript language server is configured.')
      boundedString(input.editorId, 'Editor id', 128)
      const bytes = Buffer.from(input.text, 'utf8')
      if (bytes.toString('utf8') !== input.text || bytes.length > DRAFT_LIMIT) throw new Error('Completion needs valid UTF-8 within the 8 KiB limit')
      if (!input.editorId || !Number.isSafeInteger(input.version) || input.version < 1) throw new Error('Invalid editor version')
      if (queued >= 4) throw new Error('Completion queue is full')
      const key = JSON.stringify([input.sessionId, input.editorId, input.root, input.path])
      const previous = editors.get(key)
      if (previous && (input.version < previous.version || input.version === previous.version && input.text !== previous.text)) throw new Error('Editor version is stale')
      if (!previous && editors.size >= 16) {
        const idle = [...editors].find(([, record]) => record.active === 0)
        if (!idle) throw new Error('Editor limit exceeded')
        editors.delete(idle[0])
      }
      const request = Symbol()
      const editor = previous ?? { version: input.version, text: input.text, request, active: 0 }
      Object.assign(editor, { version: input.version, text: input.text, request })
      editors.set(key, editor)
      editor.active++; queued++
      const run = async (): Promise<FilesCompleteAnswer> => {
        if (editor.request !== request) throw new Error('Completion is stale')
        completion ??= createTypeScriptCompletion({ manage: tend.manage }, lsp)
        // Browser versions are per editor; one real URI has one LSP version.
        const version = ++nextDocumentVersion
        const reply = await completion.complete({ reference: { root: input.root, path: input.path }, version, text: input.text }, { line: input.line, column: input.column })
        if (editor.request !== request) throw new Error('Completion is stale')
        return { version: input.version, items: reply.items }
      }
      const result = serial.then(run).finally(() => { editor.active--; queued-- })
      serial = result.then(() => {}, () => {})
      return result
    },
    async reveal(tend: Pick<Tend<FilesDraw, FilesCard>, 'draw'>, input: RevealInput, ctx: ActionProps) {
      if (ctx.caller.kind !== 'agent') throw new Error('A reveal is the agent’s cue.')
      const sessionId = ctx.caller.sessionId
      const file = { ...input, sessionId, machine: ctx.machine }
      const source = read(file, ctx)
      if (input.revision !== undefined) revision(input.revision)
      if (input.note !== undefined) boundedString(input.note, 'Reveal note', 2048)
      const points = [input.startLine, input.startColumn, input.endLine, input.endColumn]
      let range: FilesReveal['range']
      if (points.some(point => point !== undefined)) {
        if (points.some(point => point === undefined)) throw new Error('A reveal needs a complete range')
        range = { start: { line: input.startLine!, column: input.startColumn! }, end: { line: input.endLine!, column: input.endColumn! } }
        selectExcerpt(source, range)
      }
      const at = new Date(cueTime = Math.max(configuration.now(), cueTime + 1)).toISOString()
      reveals.set(sessionId, { root: input.root, path: input.path, at, by: 'agent', ...(range ? { range } : {}), ...(input.note === undefined ? {} : { note: input.note }), ...(input.revision === undefined ? {} : { revision: input.revision }) })
      await draw(tend, ctx)
      return { sessionId, at }
    },
  }
}
