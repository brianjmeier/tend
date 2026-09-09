import { mkdtempSync, realpathSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ManagedWork, Tend } from 'tend'
import { expect, test } from 'bun:test'
import { applyCompletion, createTypeScriptCompletion, isProvenProcessGroupPlatform, retireProcessGroup, UNPROVEN_PROCESS_GROUP, type CompletionReply, type Draft } from './typescript-completion'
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

// Detached process-group retirement is a separate platform question from the
// file ABI: Linux keeps a SIGKILLed group present until its init reaper
// collects the zombies, which this owner does not control, and it reports no
// EPERM for a zombie-only group at all. Unproven there, so Darwin arm64 only;
// see backlog/research/2026-09-09-linux-x64-enumeration-proof.md. Every test
// that spawns the owner runs exactly where the owner admits itself, so the
// predicate and its coverage cannot drift apart.
const processGroupTest = isProvenProcessGroupPlatform() ? test : test.skip
const unprovenConfig = { roots: { project: '/tmp' }, root: 'project', executable: process.execPath, args: [], tsserverPath: '/tmp/tsserver.js' }
test('the TypeScript owner refuses platforms whose process-group retirement is unproven', () => {
  expect(isProvenProcessGroupPlatform('darwin', 'arm64')).toBe(true)
  for (const [platform, arch] of [['linux', 'x64'], ['linux', 'arm64'], ['darwin', 'x64'], ['win32', 'x64']] as const) expect(isProvenProcessGroupPlatform(platform, arch)).toBe(false)
  const architecture = Object.getOwnPropertyDescriptor(process, 'arch')!
  Object.defineProperty(process, 'arch', { ...architecture, value: process.platform === 'darwin' ? 'x64' : 'arm64' })
  try {
    const owner = { manage: () => { throw new Error('The refused owner started a process group') } }
    expect(() => createTypeScriptCompletion(owner, unprovenConfig)).toThrow(UNPROVEN_PROCESS_GROUP)
  } finally { Object.defineProperty(process, 'arch', architecture) }
})
const alive = (pid: number) => { try { process.kill(-pid, 0); return true } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; if ((error as NodeJS.ErrnoException).code === 'EPERM') return true; throw error } }
const until = async (condition: () => boolean) => {
  const deadline = Date.now() + 2500
  while (!condition() && Date.now() < deadline) await Bun.sleep(10)
  expect(condition()).toBe(true)
}
for (const mode of ['stall', 'malformed', 'oversized']) processGroupTest(`configured executable ${mode} replies remain bounded and retire`, async () => {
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


const nodeExecutable = () => {
  const node = Bun.which('node')
  if (!node) throw new Error('Configure the existing Node executable')
  return node
}
/** Read the PID a fixture writes as its first stdout line. */
const reportedPid = async (stdout: ReadableStream<Uint8Array>, missing: string) => {
  const reader = stdout.getReader()
  let line = ''
  try {
    while (!line.includes('\n')) {
      const next = await reader.read()
      if (next.done) throw new Error(missing)
      line += new TextDecoder().decode(next.value)
    }
  } finally { reader.releaseLock() }
  const pid = Number(line.trim())
  expect(Number.isSafeInteger(pid) && pid > 1).toBe(true)
  return pid
}

const zombieGroup = async () => {
  const parent = Bun.spawn([nodeExecutable(), '-e', String.raw`
    const { spawn } = require('node:child_process')
    const { readSync } = require('node:fs')
    const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { detached: true, stdio: 'ignore' })
    child.on('exit', () => process.exit(0))
    process.stdout.write(child.pid + '\n')
    readSync(0, Buffer.alloc(1), 0, 1, null)
  `], { stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' })
  const pid = await reportedPid(parent.stdout, 'Zombie fixture exited before its process identity')
  let releasing: Promise<void> | undefined
  const release = () => releasing ??= (async () => { parent.stdin.end(); await parent.exited })()
  try {
    await until(() => {
      try { process.kill(-pid, 0); return false }
      catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
    })
    return { pid, release }
  } catch (error) { await release(); throw error }
}

processGroupTest('process-group retirement waits for real zombie-group disappearance after EPERM', async () => {
  const group = await zombieGroup()
  let finished = false
  const retiring = retireProcessGroup(group.pid, Promise.resolve())
  void retiring.then(() => { finished = true }, () => { finished = true })
  try {
    await Bun.sleep(20)
    expect(finished).toBe(false)
    await group.release()
    await retiring
    let absence: unknown
    try { process.kill(-group.pid, 0) } catch (error) { absence = error }
    expect(absence).toMatchObject({ code: 'ESRCH' })
  } finally { await group.release(); await retiring.catch(() => {}) }
}, 8000)

processGroupTest('process-group retirement retains EPERM when disappearance cannot be proved', async () => {
  const group = await zombieGroup()
  const started = Date.now()
  try {
    await expect(retireProcessGroup(group.pid, Promise.resolve())).rejects.toMatchObject({ code: 'EPERM' })
    expect(Date.now() - started).toBeGreaterThanOrEqual(1900)
  } finally { await group.release() }
}, 8000)


processGroupTest('process-group retirement terminates real live descendants that ignore SIGTERM', async () => {
  const parent = Bun.spawn([nodeExecutable(), '-e', String.raw`
    const { spawn } = require('node:child_process')
    process.on('SIGTERM', () => {})
    const child = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); process.stdout.write("ready"); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'ignore'] })
    child.stdout.once('data', () => process.stdout.write(child.pid + '\n'))
  `], { detached: true, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' })
  const pid = parent.pid
  try {
    const descendant = await reportedPid(parent.stdout, 'Descendant fixture exited before readiness')
    expect(alive(pid)).toBe(true)
    await retireProcessGroup(pid, parent.exited)
    expect(alive(pid)).toBe(false)
    expect(() => process.kill(descendant, 0)).toThrow()
  } finally {
    if (alive(pid)) process.kill(-pid, 'SIGKILL')
    await parent.exited
  }
}, 8000)
