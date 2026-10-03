import type { StationIo } from "../station-io"
import type { Tend } from 'tend'
import { pathToFileURL } from 'node:url'
import { join, isAbsolute } from 'node:path'
import { DRAFT_LIMIT, openRoots, type FileReference } from './rooted-read'
import { revisionOf, type Position } from './file-reference'
export type Draft = { reference: FileReference; version: number; text: string }
export type CompletionItem = { label: string; text: string; start: Position; end: Position }
export type CompletionReply = { reference: FileReference; version: number; draftRevision: string; items: CompletionItem[] }
export type SymbolKindWord = 'function' | 'method' | 'class' | 'interface' | 'type' | 'enum' | 'variable' | 'constant' | 'property' | 'other'
export type SymbolItem = { name: string; kind: SymbolKindWord; path: string; line: number; column: number; container?: string }
export type SymbolReply = { symbols: SymbolItem[]; truncated: boolean }
export const SYMBOL_LIMIT = 32
// LSP SymbolKind numbers, in the words the desk prints.
const SYMBOL_WORDS: Record<number, SymbolKindWord> = { 5: 'class', 6: 'method', 7: 'property', 8: 'property', 9: 'method', 10: 'enum', 11: 'interface', 12: 'function', 13: 'variable', 14: 'constant', 22: 'constant', 23: 'class', 26: 'type' }
export type TypeScriptConfiguration = {
  roots: Readonly<Record<string, string>>
  root: string
  executable: string
  args: readonly string[]
  tsserverPath: string
  requestTimeoutMs?: number
}
const draftBytes = (text: string) => {
  const bytes = Buffer.from(text)
  if (bytes.length > DRAFT_LIMIT || bytes.toString('utf8') !== text) throw new Error('Draft must be bounded valid UTF-8')
  return bytes
}
const offset = (text: string, position: Position) => {
  const lines = text.split('\n')
  if (!Number.isSafeInteger(position.line) || position.line < 1 || position.line > lines.length || !Number.isSafeInteger(position.column) || position.column < 0) throw new Error('Invalid completion position')
  const line = lines[position.line - 1]!
  const length = position.line < lines.length && line.endsWith('\r') ? line.length - 1 : line.length
  if (position.column > length) throw new Error('Invalid completion column')
  const index = lines.slice(0, position.line - 1).reduce((n, line) => n + line.length + 1, 0) + position.column
  const previous = text.charCodeAt(index - 1); const next = text.charCodeAt(index)
  if (previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) throw new Error('Completion splits surrogate pair')
  return index
}
export function applyCompletion(draft: Draft, reply: CompletionReply, index: number): Draft {
  if (draft.version !== reply.version || draft.reference.root !== reply.reference.root || draft.reference.path !== reply.reference.path || revisionOf(draftBytes(draft.text)) !== reply.draftRevision) throw new Error('Completion is stale')
  const item = reply.items[index]
  if (!Number.isSafeInteger(index) || !item) throw new Error('Invalid completion item')
  const start = offset(draft.text, item.start); const end = offset(draft.text, item.end)
  if (start > end) throw new Error('Reversed completion range')
  const text = draft.text.slice(0, start) + item.text + draft.text.slice(end)
  draftBytes(text)
  return { ...draft, version: draft.version + 1, text }
}
export type CompletionIo = Pick<StationIo, "clock" | "wait" | "processes" | "environment">
// Retiring an owned detached process group is a different platform question
// from the directory ABI in rooted-read.ts, and the libc proof behind
// `isVerifiedPlatform` says nothing about it. The budget below — SIGTERM, 500ms
// of polling, SIGKILL, 2000ms more — and the EPERM reading of a zombie-only
// group are proven only on Darwin arm64, by the three retirement tests in this
// directory's suite. Linux keeps a SIGKILLed group present until its reaper
// collects the zombies, and reports no EPERM for a zombie-only group at all.
// Measured there on 2026-09-09, five rounds: a killed group took 1749-1889ms to
// disappear, 87-94% of the 2000ms budget, which is the host's scheduling and
// not this code. This owner refuses to spawn on an unproven timing rule.
// See backlog/research/2026-09-09-linux-x64-enumeration-proof.md.
export const PROVEN_PROCESS_GROUP_PLATFORMS = [{ platform: 'darwin', arch: 'arm64' }] as const
export const UNPROVEN_PROCESS_GROUP = 'Unsupported platform: owned process-group retirement is verified on Darwin arm64 only'
export const isProvenProcessGroupPlatform = (platform: string = process.platform, arch: string = process.arch) =>
  PROVEN_PROCESS_GROUP_PLATFORMS.some(target => target.platform === platform && target.arch === arch)
/** Retire an owned detached process group and join its actual exit. */
export async function retireProcessGroup(pid: number, exited: Promise<unknown>, io: CompletionIo): Promise<void> {
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Invalid owned process group')
  let permissionFailure: unknown
  const signal = (value: NodeJS.Signals | 0): boolean => {
    try { io.processes.signal(-pid, value); return true }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ESRCH') return false
      if (code !== 'EPERM') throw error
      // Darwin can retain an exited, zombie-only group. Only ESRCH proves
      // disappearance; permission ambiguity also forbids further termination signals.
      permissionFailure ??= error
      return true
    }
  }
  const started = io.clock.now()
  let present = signal('SIGTERM')
  while (present && io.clock.now() < started + 500) { await io.wait(10); present = signal(0) }
  if (present && permissionFailure === undefined) present = signal('SIGKILL')
  while (present && io.clock.now() < started + 2000) { await io.wait(10); present = signal(0) }
  if (present) throw permissionFailure ?? new Error('TypeScript descendants did not exit')
  await exited
}
// Station-owned, deliberately limited to full-document UTF-16 TS/TSX completion.
// One process survives multiple requests; no SDK or per-request process wrapper.
export function createTypeScriptCompletion(tend: Pick<Tend, 'manage'>, config: TypeScriptConfiguration, io: CompletionIo) {
  // This owner spawns a detached group it must be able to retire; the file ABI
  // proof does not cover that, so it has its own predicate.
  if (!isProvenProcessGroupPlatform()) throw new Error(UNPROVEN_PROCESS_GROUP)
  const root = config.roots[config.root]
  if (!root || !isAbsolute(config.executable) || !isAbsolute(config.tsserverPath)) throw new Error('Configure absolute TypeScript executables and a named root')
  const timeoutMs = config.requestTimeoutMs ?? 5000
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) throw new Error('Invalid request timeout')
  let current: any
  let retired = false
  const start = () => {
    let owned: any
    const lifetime = tend.manage(() => {
    const child = io.processes.spawn([config.executable, ...config.args], { cwd: root, env: { ...io.environment }, detached: true, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
    const pid = child.pid
    let closed = false; let stopPromise: Promise<void> | undefined; let nextId = 0
    const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; method: string; timer: unknown }>()
    const documents = new Map<string, { version: number; text: string }>()
    const send = (value: unknown) => {
      if (closed) throw new Error('TypeScript server unavailable')
      const data = Buffer.from(JSON.stringify(value))
      if (data.length > 60 * 1024) throw new Error('LSP request byte limit exceeded')
      child.stdin.write(Buffer.concat([Buffer.from(`Content-Length: ${data.length}\r\n\r\n`), data])); void Promise.resolve(child.stdin.flush()).catch(fail)
    }
    const rejectPending = (error: Error) => { for (const [id, entry] of pending) { io.clock.clearTimeout(entry.timer); entry.reject(error); pending.delete(id) } }
    const fail = (error: unknown) => { if (closed) return; closed = true; rejectPending(error instanceof Error ? error : new Error(String(error))); void stop().catch(() => {}) }
    const request = (method: string, params: unknown) => new Promise<any>((resolve, reject) => {
      const id = ++nextId
      const timer = io.clock.setTimeout(() => { pending.delete(id); reject(new Error('TypeScript request timed out')); try { if (!closed) send({ jsonrpc: '2.0', method: '$/cancelRequest', params: { id } }) } catch (error) { fail(error) } }, timeoutMs)
      pending.set(id, { resolve, reject, timer, method })
      try { send({ jsonrpc: '2.0', id, method, params }) } catch (error) { io.clock.clearTimeout(timer); pending.delete(id); reject(error) }
    })
    const stdout = (async () => {
      const reader = child.stdout.getReader(); let buffered = Buffer.alloc(0)
      try {
        for (;;) {
          const next = await reader.read(); if (next.done) return
          buffered = Buffer.concat([buffered, next.value])
          if (buffered.length > 512 * 1024) throw new Error('LSP response buffer exceeded')
          for (;;) {
            const split = buffered.indexOf('\r\n\r\n'); if (split < 0) { if (buffered.length > 8192) throw new Error('LSP header exceeded'); break }
            const match = /^Content-Length: (\d+)$/im.exec(buffered.subarray(0, split).toString('ascii'))
            if (!match || Number(match[1]) > 256 * 1024) throw new Error('Invalid LSP frame length')
            const length = Number(match[1]); if (buffered.length < split + 4 + length) break
            const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffered.subarray(split + 4, split + 4 + length)))
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid LSP message')
            const message = parsed as Record<string, unknown>
            if (message.jsonrpc !== '2.0' || message.id !== undefined && typeof message.id !== 'number' && typeof message.id !== 'string' || message.method !== undefined && typeof message.method !== 'string') throw new Error('Invalid LSP message')
            buffered = buffered.subarray(split + 4 + length)
            if (message.method && message.id !== undefined) send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unsupported client request' } })
            else if (typeof message.id === 'number') {
              const entry = pending.get(message.id); if (!entry) continue
              pending.delete(message.id); io.clock.clearTimeout(entry.timer)
              if (message.error) entry.reject(new Error('TypeScript request refused')); else entry.resolve(message.result)
            }
          }
        }
      } catch (error) { fail(error) } finally { reader.releaseLock() }
    })()
    const stderr = (async () => {
      const reader = child.stderr.getReader(); let size = 0
      try { for (;;) { const next = await reader.read(); if (next.done) return; size += next.value.length; if (size > 64 * 1024) { fail(new Error('TypeScript stderr exceeded')); return } } }
      catch (error) { fail(error) } finally { reader.releaseLock() }
    })()
    const exited = child.exited.then(() => { closed = true; rejectPending(new Error('TypeScript server exited')) })
    const stop = () => stopPromise ??= (async () => {
      closed = true; rejectPending(new Error('TypeScript server retired'))
      await retireProcessGroup(pid, child.exited, io)
      await Promise.all([stdout, stderr])
    })()
    const ready = request('initialize', {
      processId: io.processes.pid, rootUri: pathToFileURL(root).href,
      capabilities: { general: { positionEncodings: ['utf-16'] }, textDocument: { completion: { completionItem: { snippetSupport: false } } } },
      initializationOptions: { tsserver: { path: config.tsserverPath }, disableAutomaticTypingAcquisition: true },
    }).then(result => {
      if (result?.capabilities?.positionEncoding && result.capabilities.positionEncoding !== 'utf-16') throw new Error('Unsupported LSP position encoding')
      send({ jsonrpc: '2.0', method: 'initialized', params: {} })
    })
    void ready.catch(fail)
    owned = { pid, ready, documents, request, send, closed: () => closed, stop,
      cancelCompletion: () => {
        for (const [id, entry] of pending) if (entry.method === 'textDocument/completion') {
          pending.delete(id); io.clock.clearTimeout(entry.timer); entry.reject(new Error('Completion is stale'))
          if (!closed) send({ jsonrpc: '2.0', method: '$/cancelRequest', params: { id } })
        }
      },
    }
    return { result: exited, teardown: async () => { retired = true; await stop() } }
    })
    void lifetime.catch(() => {})
    if (!owned) throw new Error('TypeScript owner retired')
    return { ...owned, lifetime }
  }
  // The document as the server holds it: opened the first time, changed
  // when the version moved, left alone when it did not. Answers the URI.
  const openDocument = (owned: any, path: string, version: number, text: string): string => {
    const uri = pathToFileURL(join(root, path)).href
    const active = owned.documents.get(path)
    if (!active) owned.send({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: path.endsWith('.tsx') ? 'typescriptreact' : 'typescript', version, text } } })
    else if (active.version !== version) owned.send({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } })
    owned.documents.set(path, { version, text })
    return uri
  }
  let serial = Promise.resolve()
  let queued = 0
  const latest = new Map<string, { version: number; text: string }>()
  const complete = async (draft: Draft, position: Position): Promise<CompletionReply> => {
    const draftRevision = revisionOf(draftBytes(draft.text))
    const cursor = offset(draft.text, position)
    if (draft.reference.root !== config.root || !/\.tsx?$/.test(draft.reference.path) || !Number.isSafeInteger(draft.version) || draft.version < 1) throw new Error('Invalid TypeScript draft')
    const roots = openRoots(config.roots)
    try { roots.read(draft.reference) } finally { roots.close() }
    const key = draft.reference.path; const previous = latest.get(key)
    if (previous && (draft.version < previous.version || draft.version === previous.version && draft.text !== previous.text)) throw new Error('Draft version is stale')
    if (!latest.has(key) && latest.size >= 2) throw new Error('Open document limit exceeded')
    if (queued >= 4) throw new Error('Completion queue is full')
    current?.cancelCompletion()
    latest.set(key, { version: draft.version, text: draft.text })
    if (retired && current && !current.closed()) throw new Error('TypeScript owner retired')
    const run = async () => {
      if (current?.closed()) { await current.lifetime; current = undefined; retired = false }
      if (retired) throw new Error('TypeScript owner retired')
      current ??= start()
      const owned = current; await owned.ready
      const uri = openDocument(owned, key, draft.version, draft.text)
      const result = await owned.request('textDocument/completion', { textDocument: { uri }, position: { line: position.line - 1, character: position.column } })
      if (latest.get(key)?.version !== draft.version || latest.get(key)?.text !== draft.text) throw new Error('Completion is stale')
      const entries = Array.isArray(result) ? result : result?.items
      const items: CompletionItem[] = []
      const prefix = /[$\p{ID_Continue}]*$/u.exec(draft.text.slice(0, cursor))![0]
      if (Array.isArray(entries)) for (const entry of entries) {
        if (items.length >= 64) break
        if (typeof entry.label !== 'string' || entry.label.length > 200 || entry.insertTextFormat === 2 || entry.additionalTextEdits?.length) continue
        const range = entry.textEdit?.range
        const replacement = range ? entry.textEdit.newText : entry.insertText ?? entry.label
        if (typeof replacement !== 'string' || entry.textEdit && !range) continue
        const item = { label: entry.label, text: replacement, start: range ? { line: range.start.line + 1, column: range.start.character } : { line: position.line, column: position.column - prefix.length }, end: range ? { line: range.end.line + 1, column: range.end.character } : position }
        try { applyCompletion(draft, { reference: draft.reference, version: draft.version, draftRevision, items: [item] }, 0) } catch { continue }
        if (Buffer.byteLength(JSON.stringify([...items, item])) > 32 * 1024) break
        items.push(item)
      }
      return { reference: draft.reference, version: draft.version, draftRevision, items }
    }
    queued++
    const result = serial.then(run).finally(() => { queued-- }); serial = result.then(() => {}, () => {})
    return result
  }
  // Every symbol the server knows by `query` across the project, in the
  // same serial lane as completion so neither runs against a server the
  // other is starting. The server knows no project until a file is open
  // in it: with none, `anchor` is read from disk and opened first, at
  // version 0 so any later completion draft (version ≥ 1) is sent as a
  // change over it rather than believed already there.
  const symbols = async (query: string, anchor?: FileReference): Promise<SymbolReply> => {
    if (typeof query !== 'string' || query.length === 0 || query.length > 200) throw new Error('Invalid symbol query')
    if (retired && current && !current.closed()) throw new Error('TypeScript owner retired')
    const run = async (): Promise<SymbolReply> => {
      if (current?.closed()) { await current.lifetime; current = undefined; retired = false }
      if (retired) throw new Error('TypeScript owner retired')
      current ??= start()
      const owned = current; await owned.ready
      if (owned.documents.size === 0 && anchor !== undefined && anchor.root === config.root && /\.tsx?$/.test(anchor.path)) {
        const roots = openRoots(config.roots)
        let text: string
        try { text = roots.read(anchor).toString('utf8') } finally { roots.close() }
        openDocument(owned, anchor.path, 0, text)
      }
      const result = await owned.request('workspace/symbol', { query })
      const prefix = pathToFileURL(root).href.replace(/\/$/, '') + '/'
      const items: SymbolItem[] = []
      let truncated = false
      if (Array.isArray(result)) for (const entry of result) {
        const uri: unknown = entry?.location?.uri
        const start = entry?.location?.range?.start
        if (typeof entry?.name !== 'string' || typeof uri !== 'string' || !uri.startsWith(prefix) || !Number.isSafeInteger(start?.line) || !Number.isSafeInteger(start?.character)) continue
        const path = decodeURIComponent(uri.slice(prefix.length))
        if (path.split('/').includes('node_modules')) continue
        if (items.length >= SYMBOL_LIMIT) { truncated = true; break }
        items.push({ name: entry.name, kind: SYMBOL_WORDS[entry.kind as number] ?? 'other', path, line: start.line + 1, column: start.character, ...(typeof entry.containerName === 'string' && entry.containerName.length > 0 ? { container: entry.containerName } : {}) })
      }
      return { symbols: items, truncated }
    }
    const result = serial.then(run); serial = result.then(() => {}, () => {})
    return result
  }
  return {
    complete,
    symbols,
    acceptDraft(previousVersion: number, draft: Draft) {
      draftBytes(draft.text)
      const previous = latest.get(draft.reference.path)
      if (draft.reference.root !== config.root || !previous || previous.version !== previousVersion || draft.version !== previousVersion + 1) throw new Error('Draft version is stale')
      latest.set(draft.reference.path, { version: draft.version, text: draft.text })
      current?.cancelCompletion()
    },
    get processId(): number | undefined { return current?.pid },
  }
}
