import { afterEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { cp, mkdir, symlink, writeFile, realpath } from "node:fs/promises"
import { join } from "node:path"
import { applyCompletion, type Draft } from "../../examples/file-authoring/typescript-completion"
import { isVerifiedPlatform, UNVERIFIED_PLATFORM } from "../../examples/file-authoring/rooted-read"
import { isProvenProcessGroupPlatform, UNPROVEN_PROCESS_GROUP } from "../../examples/file-authoring/typescript-completion"
import { closeWorlds, expectOk, installTerminal, openWorld, rpc, TEST_TIMEOUT_MS, until } from "./world"
import { hostProcessGroupSignals } from "../../apps/daemon/src/conversations/process-groups"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else if (!isVerifiedPlatform()) {
  test.skip(`file-authoring acceptance refuses this platform: ${UNVERIFIED_PLATFORM}`, () => {})
} else {
  afterEach(closeWorlds)
  const completionUnavailable = !isProvenProcessGroupPlatform() ? UNPROVEN_PROCESS_GROUP
    : !Bun.which("node") || !Bun.which("typescript-language-server") ? "Existing Node and TypeScript language server executables are required; no installation is performed"
    : undefined
  if (completionUnavailable) test.skip(`file-authoring completion acceptance needs a capability this host lacks: ${completionUnavailable}`, () => {})
  const completionTest = completionUnavailable ? test.skip : test

  test("copied file helpers preserve exact excerpts through authored actions", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "files")
    const sourceRoot = join(world.root, "file-sources")
    const storage = join(world.root, "excerpts")
    await Promise.all([directory, sourceRoot, storage].map(path => mkdir(path)))
    const original = "\uFEFFa😀\r\nb\n"
    await writeFile(join(sourceRoot, "example.txt"), original)
    await writeFile(join(world.root, "outside.txt"), "outside configured root")
    await symlink(join(world.root, "outside.txt"), join(sourceRoot, "link.txt"))
    const { import: terminalImport, terminal } = await installTerminal(world, directory)
    await Promise.all(["rooted-read.ts", "file-reference.ts", "excerpt-store.ts"].map(helper =>
      cp(join(import.meta.dir, "../../examples/file-authoring", helper), join(directory, helper))))
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local } from 'tend'
${terminalImport}import { openRoots } from './rooted-read'
import { readReference } from './file-reference'
import { openExcerptStore } from './excerpt-store'
const terminal = ${terminal}
const configured = { project: ${JSON.stringify(sourceRoot)} }
const storage = ${JSON.stringify(storage)}
export default defineStation({ starterBoard: "blank", childRoles: [], id: 'files', title: 'Files', machine: local({ terminal }), actions: {
  read: {
    description: 'Read an explicitly configured file.',
    input: { root: 'string', path: 'string' },
    run(_tend, input) {
      const roots = openRoots(configured)
      try { return readReference(roots, input) } finally { roots.close() }
    },
  },
  freeze: {
    description: 'Retain an exact excerpt at the expected source revision.',
    input: { root: 'string', path: 'string', revision: 'string', startLine: 'number', startColumn: 'number', endLine: 'number', endColumn: 'number' },
    run(_tend, input) {
      const roots = openRoots(configured)
      try {
        const store = openExcerptStore(storage)
        try { return store.freeze(roots, { root: input.root, path: input.path }, input.revision, {
          start: { line: input.startLine, column: input.startColumn },
          end: { line: input.endLine, column: input.endColumn },
        }) } finally { store.close() }
      } finally { roots.close() }
    },
  },
  readback: {
    description: 'Read a retained excerpt independently of the source.',
    input: { id: 'string' },
    run(_tend, input) {
      const store = openExcerptStore(storage)
      try { return store.read(input.id) } finally { store.close() }
    },
  },
} })
`)
    await world.host.tick()
    const reference = { root: "project", path: "example.txt" }
    const source = await expectOk(world, "actions.files.read", reference)
    expect(source.text).toBe(original)
    expect(source.revision).toBe(createHash("sha256").update(Buffer.from(original)).digest("hex"))
    const freezeRequest = { ...reference, revision: source.revision, startLine: 1, startColumn: 1, endLine: 3, endColumn: 0 }
    const frozen = await expectOk(world, "actions.files.freeze", freezeRequest)
    expect(frozen.text).toBe("a😀\r\nb\n")
    expect(frozen.reference).toEqual(reference)
    expect(frozen.revision).toBe(source.revision)
    expect(frozen.selection).toEqual({ start: { line: 1, column: 1 }, end: { line: 3, column: 0 } })
    expect(await expectOk(world, "actions.files.readback", { id: frozen.id })).toEqual(frozen)
    await writeFile(join(sourceRoot, "example.txt"), "changed source\n")
    const changed = await expectOk(world, "actions.files.read", reference)
    expect(changed.text).toBe("changed source\n")
    expect(changed.revision).not.toBe(source.revision)
    const stale = await rpc(world, "actions.files.freeze", freezeRequest)
    expect(stale.status).toBe(400)
    expect(JSON.stringify(stale.body)).toContain("revision")
    expect(await expectOk(world, "actions.files.readback", { id: frozen.id })).toEqual(frozen)
    for (const rejected of [{ root: "missing", path: "example.txt" }, { root: "project", path: "../outside.txt" }, { root: "project", path: "link.txt" }]) {
      expect((await rpc(world, "actions.files.read", rejected)).status).toBe(400)
    }
  }, TEST_TIMEOUT_MS)

  completionTest("real TS and TSX completions become revision-checked saved excerpts", async () => {
    const world = await openWorld()
    const directory = join(world.stationsRoot, "editing")
    const sourceRoot = join(world.root, "editable-files"); const storage = join(world.root, "saved-excerpts")
    await Promise.all([directory, sourceRoot, storage].map(path => mkdir(path)))
    const node = Bun.which("node"); const server = Bun.which("typescript-language-server")
    if (completionUnavailable || !node || !server) throw new Error(completionUnavailable ?? "Configure the existing Node and TypeScript language server executables")
    const config = { roots: { project: sourceRoot }, root: "project", executable: await realpath(node), args: [await realpath(server), "--stdio"], tsserverPath: await realpath(join(import.meta.dir, "../../node_modules/typescript/lib/tsserver.js")) }
    const { import: terminalImport, terminal } = await installTerminal(world, directory)
    await Promise.all(["rooted-read.ts", "file-reference.ts", "excerpt-store.ts", "typescript-completion.ts"].map(helper => cp(join(import.meta.dir, "../../examples/file-authoring", helper), join(directory, helper))))
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local } from 'tend'
${terminalImport}import { openRoots } from './rooted-read'
import { readReference } from './file-reference'
import { openExcerptStore } from './excerpt-store'
import { createTypeScriptCompletion, realCompletionIo } from './typescript-completion'
const io = realCompletionIo({ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }, process.env)
const terminal = ${terminal}
const config = ${JSON.stringify(config)}
let completion
const owner = tend => completion ??= createTypeScriptCompletion({ manage: tend.manage }, config, io)
export default defineStation({ starterBoard: "blank", childRoles: [], id: 'editing', title: 'Editing', machine: local({terminal}), actions: {
  read: { description: 'Read the saved file.', input: {path:'string'}, run(tend,input) { const roots=openRoots(config.roots); try {return readReference(roots,{root:'project',path:input.path})} finally {roots.close()} } },
  complete: { description: 'Complete this exact draft.', input: {path:'string',text:'string',version:'number',line:'number',column:'number'}, async run(tend,input) { return owner(tend).complete({reference:{root:'project',path:input.path},text:input.text,version:input.version},{line:input.line,column:input.column}) } },
  save: { description: 'Save an explicitly accepted draft.', access:'user', input: {path:'string',text:'string',version:'number',previousVersion:'number',revision:'string'}, run(tend,input) { const draft={reference:{root:'project',path:input.path},text:input.text,version:input.version};owner(tend).acceptDraft(input.previousVersion,draft);const roots=openRoots(config.roots);try{return roots.save(draft.reference,input.revision,input.text)}finally{roots.close()} } },
  freeze: { description: 'Retain the saved contribution.', input:{path:'string',revision:'string',column:'number'},run(tend,input){const roots=openRoots(config.roots);try{const store=openExcerptStore(${JSON.stringify(storage)});try{return store.freeze(roots,{root:'project',path:input.path},input.revision,{start:{line:1,column:0},end:{line:1,column:input.column}})}finally{store.close()}}finally{roots.close()}} },
  process: { description: 'Report the owned test process.', access:'user', input:{},run(tend){return {pid:owner(tend).processId}} },
} })
`)
    const fixtures = [
      { path: "example.ts", text: 'const fruit = { apple: 1 }; fruit.ap', label: "apple" },
      { path: "example.tsx", text: 'const Card = (props: { title: string }) => <div>{props.ti}</div>', label: "title" },
    ]
    for (const fixture of fixtures) await writeFile(join(sourceRoot, fixture.path), fixture.text)
    await world.host.tick()
    let processId: number | undefined
    for (const fixture of fixtures) {
      const draft: Draft = { reference: {root:"project",path:fixture.path}, version:1, text:fixture.text }
      const source = await expectOk(world,"actions.editing.read",{path:fixture.path})
      const column = fixture.path.endsWith('.tsx') ? fixture.text.indexOf('props.ti') + 'props.ti'.length : fixture.text.length
      const completion = await expectOk(world,"actions.editing.complete",{path:fixture.path,text:draft.text,version:1,line:1,column})
      const index = completion.items.findIndex((item: {label:string})=>item.label===fixture.label)
      expect(index).toBeGreaterThanOrEqual(0)
      const changed = applyCompletion(draft, completion, index)
      expect(changed.text).toContain(fixture.label)
      expect(() => applyCompletion({...draft,version:2},completion,index)).toThrow('stale')
      const saved = await expectOk(world,"actions.editing.save",{path:fixture.path,text:changed.text,version:changed.version,previousVersion:completion.version,revision:source.revision})
      expect(saved.revision).not.toBe(source.revision)
      expect((await expectOk(world,"actions.editing.read",{path:fixture.path})).text).toBe(changed.text)
      const frozen = await expectOk(world,"actions.editing.freeze",{path:fixture.path,revision:saved.revision,column:changed.text.length})
      expect(frozen.text).toBe(changed.text)
      const stale = await rpc(world,"actions.editing.save",{path:fixture.path,text:changed.text,version:changed.version,previousVersion:completion.version,revision:saved.revision})
      expect(stale.status).toBe(400)
      expect(stale.body.error.message).toBe('Draft version is stale')
      await writeFile(join(sourceRoot,fixture.path),'external edit')
      const conflict = await rpc(world,"actions.editing.save",{path:fixture.path,text:changed.text+' ',version:3,previousVersion:2,revision:saved.revision})
      expect(conflict.status).toBe(400)
      expect((await expectOk(world,"actions.editing.read",{path:fixture.path})).text).toBe('external edit')
      const current = (await expectOk(world,"actions.editing.process")).pid
      if (processId !== undefined) expect(current).toBe(processId)
      processId = current
    }
    expect(processId).toBeNumber()
    expect(() => process.kill(-processId!, 0)).not.toThrow()
    const originalPid = processId!
    process.kill(originalPid, 'SIGKILL')
    await until('the crashed language-server group to exit', () =>
      hostProcessGroupSignals.signal(originalPid, 0) ? undefined : true)
    expect(hostProcessGroupSignals.signal(originalPid, 0)).toBe(false)
    const recovery = fixtures[1]!
    const recoveryInput = {path:recovery.path,text:recovery.text,line:1,column:recovery.text.indexOf('props.ti')+'props.ti'.length}
    const [obsolete, fresh] = await Promise.all([
      rpc(world,'actions.editing.complete',{...recoveryInput,version:4}),
      rpc(world,'actions.editing.complete',{...recoveryInput,version:5}),
    ])
    const recoveryReplies = JSON.stringify({ obsolete, fresh })
    expect(obsolete.status, recoveryReplies).toBe(400)
    expect(fresh.status, recoveryReplies).toBe(200)
    expect(fresh.body.items.some((item:{label:string})=>item.label==='title')).toBe(true)
    expect(fresh.body.version).toBe(5)
    processId = (await expectOk(world,'actions.editing.process')).pid
    expect(processId).not.toBe(originalPid)
    await world.runtime.dispose()
    let alive = true
    try { process.kill(-processId!,0) } catch (error) { if ((error as NodeJS.ErrnoException).code==='ESRCH') alive=false; else throw error }
    expect(alive).toBe(false)
  }, TEST_TIMEOUT_MS)

}
