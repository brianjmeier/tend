import { mkdtempSync, realpathSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ManagedWork, Tend } from 'tend'
import { expect, test } from 'bun:test'
import { applyCompletion, createTypeScriptCompletion, type CompletionReply, type Draft } from './typescript-completion'
import { revisionOf } from './file-reference'
const draft: Draft = { reference: { root: 'project', path: 'a.ts' }, version: 2, text: 'const a = "😀"; a.to' }
const reply: CompletionReply = { reference: draft.reference, version: 2, draftRevision: revisionOf(Buffer.from(draft.text)), items: [{ label: 'toString', text: 'toString', start: { line: 1, column: 18 }, end: { line: 1, column: 20 } }] }
test('completion applies only to the exact draft version and UTF16 range', () => {
  const result = applyCompletion(draft, reply, 0)
  expect(result.text).toBe('const a = "😀"; a.toString')
  expect(result.version).toBe(3)
  expect(() => applyCompletion({ ...draft, version: 3 }, reply, 0)).toThrow('stale')
  expect(() => applyCompletion({ ...draft, text: draft.text + 'x' }, reply, 0)).toThrow('stale')
  expect(() => applyCompletion(draft, { ...reply, reference: { ...draft.reference, path: 'b.ts' } }, 0)).toThrow('stale')
})
test('completion rejects invalid ranges, surrogate splits and oversized edits', () => {
  for (const item of [ { ...reply.items[0]!, start: { line: 1, column: 12 } }, { ...reply.items[0]!, end: { line: 1, column: 999 } }, { ...reply.items[0]!, text: 'x'.repeat(8193) } ]) {
    expect(() => applyCompletion(draft, { ...reply, items: [item] }, 0)).toThrow()
  }
})

const nativeTest = process.platform === 'darwin' && process.arch === 'arm64' ? test : test.skip
const alive = (pid: number) => { try { process.kill(-pid, 0); return true } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; if ((error as NodeJS.ErrnoException).code === 'EPERM') return true; throw error } }
const until = async (condition: () => boolean) => {
  const deadline = Date.now() + 2500
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}
for (const mode of ['stall', 'malformed', 'oversized']) nativeTest(`configured executable ${mode} replies remain bounded and retire`, async () => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'lsp-fault-')))
  writeFileSync(join(directory, 'a.ts'), draft.text)
  const work: ManagedWork<unknown>[] = []
  const lifetimes: Promise<unknown>[] = []
  const owner: Pick<Tend, 'manage'> = { manage<T>(start: () => ManagedWork<T>) {
    const active = start(); work.push(active)
    const lifetime = active.result.finally(() => active.teardown()); lifetimes.push(lifetime); void lifetime.catch(() => {})
    return lifetime
  } }
  const completion = createTypeScriptCompletion(owner, { roots: { project: directory }, root: 'project', executable: process.execPath, args: [new URL('./lsp-fault-fixture.ts', import.meta.url).pathname, mode, join(directory, 'events')], tsserverPath: new URL('../../node_modules/typescript/lib/tsserver.js', import.meta.url).pathname, requestTimeoutMs: 1500 })
  try {
    const started = Date.now()
    const pending = completion.complete(draft, { line: 1, column: 20 })
    await until(() => completion.processId !== undefined)
    const pid = completion.processId!
    expect(Number.isSafeInteger(pid) && pid > 0).toBe(true)
    await expect(pending).rejects.toThrow(mode === 'stall' ? 'timed out' : mode === 'oversized' ? 'frame length' : 'Invalid LSP message')
    expect(Date.now() - started).toBeLessThan(4000)
    if (mode === 'stall') {
      await until(() => existsSync(join(directory, 'events')) && readFileSync(join(directory, 'events'), 'utf8') === 'completion\ncancel\n')
      expect(readFileSync(join(directory, 'events'), 'utf8')).toBe('completion\ncancel\n')
      await Promise.all(work.map(active => active.teardown()))
    }
    await until(() => !alive(pid))
    await Promise.all(lifetimes)
  } finally {
    await Promise.all(work.map(active => active.teardown()))
    await Promise.allSettled(lifetimes)
    rmSync(directory, { recursive: true, force: true })
  }
}, 8000)
