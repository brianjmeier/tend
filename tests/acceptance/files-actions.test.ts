import { afterEach, expect, test } from 'bun:test'
import { cp, mkdir, writeFile, readFile, realpath, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { closeWorlds, expectOk, installTerminal, openWorld, region, rpc, sessionById, TEST_TIMEOUT_MS, type World } from './world'
import { isVerifiedPlatform, UNVERIFIED_PLATFORM } from '../../examples/file-authoring/rooted-read'
import { isProvenProcessGroupPlatform, UNPROVEN_PROCESS_GROUP } from '../../examples/file-authoring/typescript-completion'

if (process.env.TEND_ACCEPTANCE !== '1') {
  test.skip('files-actions acceptance: set TEND_ACCEPTANCE=1', () => {})
} else if (!isVerifiedPlatform()) {
  test.skip(`the files backend refuses this platform: ${UNVERIFIED_PLATFORM}`, () => {})
} else {
  afterEach(closeWorlds)
  const completionUnavailable = !isProvenProcessGroupPlatform() ? UNPROVEN_PROCESS_GROUP
    : !Bun.which('node') || !Bun.which('typescript-language-server') ? 'Existing Node and TypeScript language server executables are required; no installation is performed'
    : undefined
  if (completionUnavailable) test.skip(`files completion acceptance needs a capability this host lacks: ${completionUnavailable}`, () => {})
  const completionTest = completionUnavailable ? test.skip : test
  const setup = async (world: World, stationId: string, lsp: boolean) => {
    const directory = join(world.stationsRoot, stationId)
    const root = join(world.root, `${stationId}-sources`)
    await mkdir(root); await mkdir(join(directory, 'source/stations/files'), {recursive:true})
    await mkdir(join(directory,'source/file-authoring'),{recursive:true})
    const terminal = await installTerminal(world, directory)
    await Promise.all(['tend.station.ts','backend.ts','types.ts'].map(file => cp(join(import.meta.dir,'../../examples/stations/files',file),join(directory,'source/stations/files',file))))
    await Promise.all(['rooted-read.ts','file-reference.ts','typescript-completion.ts'].map(file => cp(join(import.meta.dir,'../../examples/file-authoring',file),join(directory,'source/file-authoring',file))))
    let typescript
    if (lsp) {
      const node = Bun.which('node'), server = Bun.which('typescript-language-server')
      if (completionUnavailable || !node || !server) throw new Error(completionUnavailable ?? 'Existing Node and TypeScript language server are required; no installation is performed')
      typescript = {roots:{project:root},root:'project',executable:'/bin/sh',args:['-c','printf "%s\\n" "$$" >> "$1"; shift; exec "$@"','files-lsp',join(root,'lsp-pids'),await realpath(node),await realpath(server),'--stdio'],tsserverPath:await realpath(join(import.meta.dir,'../../node_modules/typescript/lib/tsserver.js'))}
    }
    await writeFile(join(directory,'tend.station.ts'), `${terminal.import}
import { defineStation } from 'tend'
import { filesStation } from './source/stations/files/tend.station'
import { realCompletionIo } from './source/file-authoring/typescript-completion'
const io = realCompletionIo({ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }, process.env)
const typescript = ${JSON.stringify(typescript)}
const desk = filesStation({now:()=>0,terminal:${terminal.terminal},roots:${JSON.stringify([{name:'project',label:'Project',absolutePath:root}])},typescript:typescript === undefined ? undefined : { ...typescript, io }})
export default defineStation({ ...desk, id: ${JSON.stringify(stationId)}, actions: { ...desk.actions,
  redraw: { description: 'Redraw the current file cues.', access: 'user', input: {}, run: (tend, _input, ctx) => desk.loop.run(tend, ctx) },
  grantReveal: {
  description: 'Grant this session its reveal cue.', access: 'user', input: { sessionId: 'string' },
  run: (tend, input) => tend.grants.mint({ sessionId: input.sessionId, for: 'session', resources: ['@action'], operations: [${JSON.stringify(`actions.${stationId}.filesReveal`)}], epoch: 'files-reveal' }),
} } })
`)
    await world.host.tick()
    const session = await expectOk(world,'sessions.spawn',{stationId,displayName:'Pair',launch:{executable:'/bin/sleep',args:['60']}})
    const recorded = sessionById(world, session.id)
    return {world,root,input:{sessionId:session.id,machine:'local',root:'project',path:'a.ts'},token:recorded.token}
  }
  test('the actual file actions bind files and reveal to the real session credential', async () => {
    const {world,root,input,token} = await setup(await openWorld(), 'files', false)
    const exact = '\uFEFFhello😀\r\n'; await writeFile(join(root,'a.ts'),exact)
    await symlink('a.ts',join(root,'link.ts'))
    const listed = await expectOk(world,'actions.files.filesList',{sessionId:input.sessionId,root:'project',path:''})
    expect(listed.entries).toContainEqual({name:'a.ts',kind:'file'})
    expect(listed.entries).toContainEqual({name:'link.ts',kind:'link'})
    const source = await expectOk(world,'actions.files.filesRead',input)
    expect(source.text).toBe(exact)
    const save = {...input,expectedRevision:source.revision,text:'saved\r\n'}
    expect((await expectOk(world,'actions.files.filesSave',save)).kind).toBe('saved')
    await writeFile(join(root,'a.ts'),'external')
    const conflict = await expectOk(world,'actions.files.filesSave',save)
    expect(conflict).toEqual({kind:'conflict',saved:await expectOk(world,'actions.files.filesRead',input)})
    expect(await readFile(join(root,'a.ts'),'utf8')).toBe('external')
    for (const bad of [{...input,sessionId:'missing'},{...input,machine:'remote'},{...input,root:'missing'},{...input,path:'../outside'},{...input,path:'link.ts'}]) expect((await rpc(world,'actions.files.filesRead',bad)).status).toBe(400)
    for (const [name,body] of [['filesRead',input],['filesSave',save],['filesList',{sessionId:input.sessionId,root:'project',path:''}],['filesComplete',{...input,editorId:'a',version:1,text:'',line:1,column:0}]] as const) {
      expect((await rpc(world,`actions.files.${name}`,body,token)).status).toBe(400)
    }
    expect(world.host.actionTools({kind:'agent',stationId:'files'}).map(tool=>tool.name)).toEqual(['actions.files.filesReveal'])
    const cue = {root:'project',path:'a.ts',note:'Look here'}
    expect((await rpc(world,'actions.files.filesReveal',cue)).body.error.message).toBe('A reveal is the agent’s cue.')
    expect((await rpc(world,'actions.files.filesReveal',cue,token)).body.error.message).toBe('The Tend session credential has no current grant for that procedure.')
    await expectOk(world,'actions.files.grantReveal',{sessionId:input.sessionId})
    expect((await rpc(world,'actions.files.filesReveal',{...cue,sessionId:'forged'},token)).status).toBe(400)
    const revealed = await expectOk(world,'actions.files.filesReveal',cue,token)
    expect(revealed.sessionId).toBe(input.sessionId)
    const draw = region(world, 'files')
    expect(draw.reveal[input.sessionId]).toMatchObject({...cue,by:'agent',at:revealed.at})
    await expectOk(world,'actions.files.redraw')
    expect(region(world,'files').reveal[input.sessionId]).toMatchObject({...cue,by:'agent',at:revealed.at})
    expect(draw.lsp.kind).toBe('off')
    const current = await expectOk(world,'actions.files.filesRead',input)
    expect((await expectOk(world,'actions.files.filesSave',{...input,text:'\u0001'.repeat(8192),expectedRevision:current.revision})).kind).toBe('saved')
    expect((await rpc(world,'actions.files.filesSave',{...input,text:'x'.repeat(8193),expectedRevision:current.revision})).status).toBe(400)
  }, TEST_TIMEOUT_MS)

  test('two Files declarations keep their roots and reveal cues separate', async () => {
    const world = await openWorld()
    const first = await setup(world, 'files', false)
    const second = await setup(world, 'other-files', false)
    await writeFile(join(first.root,'a.ts'),'first root')
    await writeFile(join(second.root,'a.ts'),'second root')
    expect((await expectOk(world,'actions.files.filesRead',first.input)).text).toBe('first root')
    expect((await expectOk(world,'actions.other-files.filesRead',second.input)).text).toBe('second root')
    expect((await rpc(world,'actions.files.filesRead',second.input)).status).toBe(400)
    expect((await rpc(world,'actions.other-files.filesRead',first.input)).status).toBe(400)
    const cue = {root:'project',path:'a.ts'}
    await expectOk(world,'actions.files.grantReveal',{sessionId:first.input.sessionId})
    await expectOk(world,'actions.other-files.grantReveal',{sessionId:second.input.sessionId})
    const firstCue = await expectOk(world,'actions.files.filesReveal',{...cue,note:'First cue'},first.token)
    const secondCue = await expectOk(world,'actions.other-files.filesReveal',{...cue,note:'Second cue'},second.token)
    await expectOk(world,'actions.files.redraw')
    await expectOk(world,'actions.other-files.redraw')
    expect(region(world,'files').reveal).toEqual({[first.input.sessionId]:{...cue,note:'First cue',by:'agent',at:firstCue.at}})
    expect(region(world,'other-files').reveal).toEqual({[second.input.sessionId]:{...cue,note:'Second cue',by:'agent',at:secondCue.at}})
  }, TEST_TIMEOUT_MS)

  completionTest('two real editors complete independent versions through one TypeScript owner', async () => {
    const {world,root,input} = await setup(await openWorld(), 'files', true)
    await writeFile(join(root,'a.ts'),'export {}')
    const a = {...input,editorId:'editor-a',version:20,text:'const fruit = { apple: 1 }; fruit.ap',line:1,column:34}
    a.column = a.text.length
    const b = {...input,editorId:'editor-b',version:1,text:'const fruit = { banana: 1 }; fruit.ba',line:1,column:0}; b.column=b.text.length
    const [one,two] = await Promise.all([expectOk(world,'actions.files.filesComplete',a),expectOk(world,'actions.files.filesComplete',b)])
    expect(one.version).toBe(20); expect(one.items.some((item:any)=>item.label==='apple')).toBe(true)
    expect(two.version).toBe(1); expect(two.items.some((item:any)=>item.label==='banana')).toBe(true)
    expect((await rpc(world,'actions.files.filesComplete',{...a,version:19})).status).toBe(400)
    const [stale, fresh] = await Promise.all([
      rpc(world,'actions.files.filesComplete',{...a,version:21}),
      rpc(world,'actions.files.filesComplete',{...a,version:22}),
    ])
    expect(stale.status).toBe(400)
    expect(fresh.status).toBe(200); expect(fresh.body.version).toBe(22)
    await writeFile(join(root,'component.tsx'),'export {}')
    const tsx = 'const Card = (props: { title: string }) => <div>{props.ti}</div>'
    const tsxReply = await expectOk(world,'actions.files.filesComplete',{...input,path:'component.tsx',editorId:'editor-c',version:1,text:tsx,line:1,column:tsx.indexOf('props.ti')+'props.ti'.length})
    expect(tsxReply.items.some((item:any)=>item.label==='title')).toBe(true)
    const saved = await expectOk(world,'actions.files.filesRead',input)
    expect(saved.text).toBe('export {}')
    expect((await expectOk(world,'actions.files.filesSave',{...input,expectedRevision:saved.revision,text:'independent save'})).kind).toBe('saved')
    const entry = join(world.stationsRoot,'files','tend.station.ts')
    await writeFile(entry, `${await readFile(entry,'utf8')}\n// reload the Files declaration\n`)
    await world.host.tick()
    const pending = world.writer.current().stations.find(station => station.id === 'files')?.pendingVersion
    if (!pending) throw new Error('The Files declaration did not offer its replacement.')
    await world.host.reload('files',pending.fingerprint)
    const reset = await expectOk(world,'actions.files.filesComplete',{...a,version:19})
    expect(reset.version).toBe(19)
    expect(reset.items.some((item:any)=>item.label==='apple')).toBe(true)
    const pids = (await readFile(join(root,'lsp-pids'),'utf8')).trim().split('\n').map(Number)
    await world.runtime.dispose()
    for (const pid of pids) {
      let stopped = false
      try { process.kill(-pid,0) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') stopped = true; else throw error }
      expect(stopped).toBe(true)
    }
  }, TEST_TIMEOUT_MS)
}
