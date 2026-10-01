import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, realpathSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ActionProps, Tend } from 'tend'
import { createFilesBackend } from './backend'
import type { FilesDraw, FilesCard } from './types'
import { isVerifiedPlatform } from '../../file-authoring/rooted-read'
import { isProvenProcessGroupPlatform, UNPROVEN_PROCESS_GROUP } from '../../file-authoring/typescript-completion'
const supported = isVerifiedPlatform()
const nativeTest = supported ? test : test.skip
const garbage: string[] = []
afterEach(() => { for (const path of garbage.splice(0)) rmSync(path, {recursive:true,force:true}) })
const fixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'files-'))); garbage.push(root)
  const draws: FilesDraw[] = []
  const tend = { draw: async (draw: FilesDraw) => { draws.push(draw) } } as Tend<FilesDraw, FilesCard>
  const backend = createFilesBackend(tend, { roots:[{name:'project',label:'Project',absolutePath:root}] })
  const ctx: ActionProps = { machine: "local", id:'files',title:'Files',sessions:[{id:'s',machine:'local',displayName:'S',alive:true}], requests: [], asked: [], fallback: null,caller:{kind:'user'} }
  const input = {sessionId:'s',machine:'local',root:'project',path:'a.ts'}
  writeFileSync(join(root, 'a.ts'), '\uFEFFhello😀\r\n')
  return {root,backend,ctx,input,draws}
}
nativeTest('the files backend saves independently of completion and reports exact external conflicts', async () => {
  const {root,backend,ctx,input} = fixture()
  const source = backend.read(input,ctx)
  expect(source.text).toBe('\uFEFFhello😀\r\n')
  expect(backend.save({...input,text:'',expectedRevision:source.revision},ctx).kind).toBe('saved')
  expect(readFileSync(join(root,'a.ts'),'utf8')).toBe('')
  const empty = backend.read(input,ctx)
  writeFileSync(join(root,'a.ts'),'external\r\n')
  const conflict = backend.save({...input,text:'overwrite',expectedRevision:empty.revision},ctx)
  expect(conflict).toEqual({kind:'conflict',saved:backend.read(input,ctx)})
  if (conflict.kind !== 'conflict') throw new Error('Expected an external conflict')
  expect(readFileSync(join(root,'a.ts'),'utf8')).toBe('external\r\n')
  expect(() => backend.save({...input,text:'x'.repeat(8193),expectedRevision:conflict.saved.revision},ctx)).toThrow('limit')
})
nativeTest('the files backend rejects forged authority and uses only the agent caller for reveal', async () => {
  const {root,backend,ctx,input,draws} = fixture()
  for (const bad of [{...input,sessionId:'missing'},{...input,machine:'elsewhere'},{...input,root:'missing'},{...input,path:'../a.ts'}]) expect(() => backend.read(bad,ctx)).toThrow()
  expect(() => backend.read(input,{...ctx,sessions:[{...ctx.sessions[0]!,machine:'remote'}]})).toThrow('machine')
  symlinkSync('a.ts',join(root,'link.ts'))
  expect(() => backend.read({...input,path:'link.ts'},ctx)).toThrow()
  await expect(backend.reveal({root:'project',path:'a.ts'},ctx)).rejects.toThrow('agent')
  const agent: ActionProps = {...ctx,caller:{kind:'agent',sessionId:'s'}}
  const one = await backend.reveal({root:'project',path:'a.ts'},agent)
  const two = await backend.reveal({root:'project',path:'a.ts'},agent)
  expect(one.sessionId).toBe('s'); expect(two.at > one.at).toBe(true)
  expect(draws.at(-1)?.reveal.s?.by).toBe('agent')
  expect(draws.at(-1)?.lsp.kind).toBe('off')
})
nativeTest('the files backend authorizes files against the hosting machine it is told, never a local literal', async () => {
  const {backend,input,draws} = fixture()
  // Hosted on a remote daemon, the station's canonical machine is that daemon's
  // id; its sessions stand there and their files are its. The wire's machine
  // must say so honestly: the local literal is a mismatch, not a default.
  const peer = 'brian@dev.internal'
  const hosted: ActionProps = { machine: peer, id:'files', title:'Files', sessions:[{id:'s',machine:peer,displayName:'S',alive:true}], requests: [], asked: [], fallback: null, caller:{kind:'user'} }
  const remoteFile = {...input, machine: peer}
  expect(backend.read(remoteFile, hosted).text).toBe('\uFEFFhello😀\r\n')
  expect(backend.list({sessionId:'s',root:'project',path:''}, hosted).entries).toContainEqual({name:'a.ts',kind:'file'})
  expect(() => backend.read(input, hosted)).toThrow(`machine (${peer})`)
  expect(() => backend.read(remoteFile, {...hosted, sessions:[{...hosted.sessions[0]!, machine:'local'}]})).toThrow(`machine (${peer})`)
  expect(() => backend.read(remoteFile, {...hosted, machine: undefined} as unknown as ActionProps)).toThrow('execution machine is unavailable')
  const cue = await backend.reveal({root:'project',path:'a.ts',note:'Look here'}, {...hosted, caller:{kind:'agent',sessionId:'s'}})
  expect(cue.sessionId).toBe('s')
  expect(draws.at(-1)?.reveal.s).toMatchObject({root:'project',path:'a.ts',note:'Look here',by:'agent',at:cue.at})
})
nativeTest('the files backend bounds encoded read replies and preserves save UTF-8 limits', () => {
  const {root,backend,ctx,input} = fixture()
  const beforeExternal = backend.read(input,ctx)
  writeFileSync(join(root,'a.ts'),'\u0001'.repeat(170000))
  expect(() => backend.read(input,ctx)).toThrow('reply')
  expect(() => backend.save({...input,text:'refused',expectedRevision:beforeExternal.revision},ctx)).toThrow('reply')
  expect(readFileSync(join(root,'a.ts'),'utf8')).toBe('\u0001'.repeat(170000))
  writeFileSync(join(root,'a.ts'),'small')
  const saved = backend.read(input,ctx)
  expect(() => backend.save({...input,text:'\ud800',expectedRevision:saved.revision},ctx)).toThrow('UTF-8')
  expect(backend.save({...input,text:'\u0001'.repeat(8192),expectedRevision:saved.revision},ctx).kind).toBe('saved')
})

nativeTest('a TypeScript configuration is refused where process-group retirement is unproven, files are not', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'files-'))); garbage.push(root)
  const tend = { draw: async (_draw: FilesDraw) => {} } as Tend<FilesDraw, FilesCard>
  const roots = [{name:'project',label:'Project',absolutePath:root}]
  const typescript = { roots:{project:root}, root:'project', executable:process.execPath, args:[], tsserverPath:join(root,'tsserver.js') }
  // Linux x64 has the file ABI proof and no process-group proof: exactly the
  // pair that separates the two capabilities.
  const described = (['platform', 'arch'] as const).map(key => [key, Object.getOwnPropertyDescriptor(process, key)!] as const)
  for (const [key, value] of [['platform', 'linux'], ['arch', 'x64']] as const) Object.defineProperty(process, key, { ...Object.getOwnPropertyDescriptor(process, key)!, value })
  try {
    expect(isVerifiedPlatform()).toBe(true)
    expect(isProvenProcessGroupPlatform()).toBe(false)
    expect(() => createFilesBackend(tend, { roots, typescript })).toThrow(UNPROVEN_PROCESS_GROUP)
    // The narrower capability is refused on its own; reading files still is not.
    writeFileSync(join(root, 'a.ts'), 'hello')
    const backend = createFilesBackend(tend, { roots })
    const ctx: ActionProps = { machine: "local", id:'files',title:'Files',sessions:[{id:'s',machine:'local',displayName:'S',alive:true}], requests: [], asked: [], fallback: null,caller:{kind:'user'} }
    expect(backend.read({sessionId:'s',machine:'local',root:'project',path:'a.ts'}, ctx).text).toBe('hello')
  } finally { for (const [key, value] of described) Object.defineProperty(process, key, value) }
})
