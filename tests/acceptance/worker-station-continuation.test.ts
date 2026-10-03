import { afterEach, expect, test } from "bun:test"
import { cp, mkdir, writeFile, readFile, rm, stat } from "node:fs/promises"
import { join } from "node:path"
import { closeWorlds, openWorld, installTerminal, expectOk, exists, liveSessions, until, sessionById, rpc, type World } from "./world"

afterEach(closeWorlds)
const example = join(import.meta.dir, "../../examples/stations/delivery-workflow")
const install = async (world: World, directory: string, id: string, builder = false, setup?: { model: {provider:string;modelId:string}; instructions:string }) => {
  const terminal = await installTerminal(world, directory)
  await cp(example, join(directory, "source"), { recursive: true, filter: source => !source.endsWith(".test.ts") && !source.endsWith(".test.tsx") })
  await writeFile(join(directory, "tend.station.ts"), `import { deliveryStation } from './source/station'
import { defineStation, local } from 'tend'
import { piSessionFileOf, piTransport } from 'tend/agents'
${terminal.import}
const base = deliveryStation({clock:{ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },id:${JSON.stringify(id)},machine:local({terminal:${terminal.terminal},agent:{id:"delivery-peer",transport:piTransport(),command:({stateDir,resume})=>({executable:${JSON.stringify(process.execPath)},args:[${JSON.stringify(join(example,"tests/worker-peer.ts"))},"--session",piSessionFileOf(stateDir,resume)],env:{DELIVERY_TEST_HOME:${JSON.stringify(world.home)}}})}}),stateDirectory:${JSON.stringify(join(world.root, "authored", id))},setup:${JSON.stringify(setup)},childModel:{provider:"fixture",modelId:"review-model"},${builder ? `creation:{templateDirectory:${JSON.stringify(join(world.root,"template"))},sourceDirectory:${JSON.stringify(join(world.root,"written"))},destinationName:'review',stationId:'review',stationsRoot:${JSON.stringify(world.stationsRoot)}},` : ""}})

export default defineStation({...base, sessionCapabilities: { forSession(session, ctx) {
  const held = ctx.sessions.find(candidate => candidate.id === session.id && candidate.conversation)
  if (!held) return []
  const names = held.parentId ? ['report'] : ${JSON.stringify(["move", "spawn", ...(setup ? ["setup", "inspect"] : []), ...(builder ? ["create"] : [])])}
  return [{resources: ['@action'], operations: names.map(name => 'actions.' + ${JSON.stringify(id)} + '.' + name)}]
} }})
`)
}

test("authored creation returns actual readiness before a missing destination is used", async () => {
  const world = await openWorld()
  await install(world, join(world.root, "template"), "review")
  await install(world, join(world.stationsRoot, "delivery"), "delivery", true)
  await world.host.tick()
  expect(world.writer.current().stations.some(c => c.id === "review")).toBe(false)
  const receipt = await expectOk(world, "actions.delivery.create", { requestId: "first", invocationId: "create-first" })
  expect(receipt.stationId).toBe("review")
  expect(receipt.activation.machine).toBe("local")
  expect(receipt.activation.fingerprint.length).toBeGreaterThan(0)
  expect(await expectOk(world, "actions.review.inspect")).toMatchObject({ stationId: "review" })
  expect(liveSessions(world)).toHaveLength(0)
}, 30_000)

const observations = async (world: World) => {
  try { return (await readFile(join(world.home,"worker-observations.jsonl"),"utf8")).split("\n").filter(Boolean).map(line=>JSON.parse(line)) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error }
}
const drive = async (world: World, id: string, tag: string, steps: {name:string;input?:Record<string,unknown>}[]) => {
  await expectOk(world,"sessions.prompt",{id,message:JSON.stringify({tag,steps}),recall:null})
  return until(tag,async()=>{
    const found=(await observations(world)).filter(row=>row.id===id && row.value.tag===tag)
    return found.length===steps.length?found.map(row=>row.value):undefined
  })
}
/** Reload a station's pending version through the ordinary public RPC, as a user would. */
const publicReload = async (world: World, stationId: string) => {
  const fingerprint = world.writer.current().stations.find(station => station.id === stationId)!.pendingVersion!.fingerprint
  await expectOk(world, "host.reload", { stationId, expectedFingerprint: fingerprint })
}
/** A moved session's resources follow it (ADR 2026-10-01, one owner per clone): the source hands them over on move, the destination takes them in, and the source keeps none. */
const handedOver=async(world:World,sessionId:string,from:string,to:string)=>{
  const at=(station:string)=>join(world.root,"authored",station,"resources",sessionId)
  await until(`${sessionId}'s resources handed from ${from} to ${to}`,async()=>{
    await world.host.tick()
    return exists(at(to))&&!exists(at(from))?true:undefined
  })
}

test("a real scoped worker creates, moves with its history and spawns a distinct briefed child",async()=>{
  const world=await openWorld()
  await install(world,join(world.root,"template"),"review")
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await install(world,join(world.stationsRoot,"planner"),"planner")
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:"original",brief:"Prepare the PR and continue into review",invocationId:"start-worker"})
  const planner=await expectOk(world,"sessions.spawn",{stationId:"planner",displayName:"Planner",conversation:{}})
  const before=sessionById(world,worker.id)
  const [unrelated]=await drive(world,worker.id,"unrelated",[{name:"actions.delivery.inspect"}])
  expect(unrelated.status).not.toBe(200)
  const [plannerTools, deniedCreate, deniedLoad]=await drive(world,planner.id,"planner",[{name:"tools"},{name:"actions.delivery.create",input:{requestId:"denied"}},{name:"stations.load",input:{}}])
  expect(deniedCreate.status).not.toBe(200)
  expect(deniedLoad.status).not.toBe(200)
  expect(JSON.stringify(plannerTools.body)).not.toContain("actions.delivery.create")
  const answers=await drive(world,worker.id,"continue",[
    {name:"tools"},
    {name:"actions.delivery.create",input:{requestId:"worker-create",invocationId:"worker-create"}},
    {name:"actions.delivery.move",input:{invocationId:"worker-move"}},
    {name:"actions.review.spawn",input:{key:"chunk-a",brief:"Implement chunk A and report evidence",invocationId:"chunk-a"}},
    {name:"tools"},
  ])
  expect(answers.map(a=>a.status)).toEqual([200,200,200,200,200])
  expect(JSON.stringify(answers[0].body)).toContain("actions.delivery.create")
  expect(JSON.stringify(answers[4].body)).not.toContain("actions.delivery.create")
  const moved=sessionById(world,worker.id)
  expect(moved.stationId).toBe("review")
  expect(moved.token).toBe(before.token)
  expect(moved.run).toMatchObject({kind:"conversation", program:"delivery-peer",stateDir:(before.run as any).stateDir})
  expect(moved.lifecycleOwner).toEqual({stationId:"review"})
  const child=sessionById(world,answers[3].body.id)
  expect(child.id).not.toBe(worker.id)
  expect(child.stationId).toBe("review")
  expect(child.parentId).toBe(worker.id)
  expect(child.machine).toBe("local")
  expect(child.lifecycleOwner).toEqual({stationId:"review"})
  expect(JSON.stringify(child.run)).toContain("delivery-peer")
  expect(JSON.stringify(child.run)).toContain("review-model")
  await until("child brief",async()=>(await observations(world)).some(row=>row.id===child.id&&row.value.brief==="Implement chunk A and report evidence")?true:undefined)
  expect(JSON.stringify(await expectOk(world,"sessions.transcript",{id:worker.id}))).toContain("worker-create")
  const [report]=await drive(world,child.id,"report",[{name:"actions.review.report",input:{key:"chunk-a",result:"Chunk A implementation ready for independent review"}}])
  expect(report.status).toBe(200)
  expect((await expectOk(world,"actions.review.inspect")).children[0].result).toBe("Chunk A implementation ready for independent review")
  const retried=await drive(world,worker.id,"retry",[
    {name:"actions.review.spawn",input:{key:"chunk-a",brief:"Implement chunk A and report evidence",invocationId:"chunk-a"}},
    {name:"actions.review.spawn",input:{key:"chunk-a",brief:"Implement chunk A and report evidence",invocationId:"chunk-a-fresh"}},
  ])
  expect(retried.map(answer=>answer.body.id)).toEqual([child.id,child.id])
  expect(liveSessions(world)).toHaveLength(3)
  await expectOk(world,"actions.delivery.retain")
  await handedOver(world,worker.id,"delivery","review")
  expect(await stat(join(world.stationsRoot,"review"))).toBeDefined()
  expect(await stat(join(world.root,"authored","review","resources",child.id))).toBeDefined()
  await expectOk(world,"actions.delivery.remove",{invocationId:"remove-created"})
  await world.host.tick()
  expect(sessionById(world,worker.id).stationId).toBe("review")
  expect(sessionById(world,child.id).stationId).toBe("review")
  expect(JSON.stringify(world.writer.current().stations.find(station=>station.id==="review")?.conditions)).toContain("station-unavailable")
  // The moved worker's owner is the station it stands in: while that station is gone, nothing can truthfully release what it holds.
  expect((await rpc(world,"sessions.archive",{id:worker.id})).status).not.toBe(200)
  expect((await rpc(world,"sessions.archive",{id:child.id})).status).not.toBe(200)
  expect(await stat(join(world.root,"authored","review","resources",worker.id))).toBeDefined()
  expect(await stat(join(world.root,"authored","review","resources",child.id))).toBeDefined()
  await cp(join(world.root,"template"),join(world.stationsRoot,"review"),{recursive:true})
  await world.host.tick()
  await expectOk(world,"sessions.archive",{id:worker.id})
  await expectOk(world,"sessions.archive",{id:child.id})
  await expect(stat(join(world.root,"authored","review","resources",worker.id))).rejects.toMatchObject({code:"ENOENT"})
  await expect(stat(join(world.root,"authored","review","resources",child.id))).rejects.toMatchObject({code:"ENOENT"})
},45_000)


test("interruption after readiness recovers the saved receipt and continues without another source or worker",async()=>{
  const world=await openWorld()
  await install(world,join(world.root,"template"),"review")
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:"restart",brief:"Continue after restart",invocationId:"start"})
  const [ready]=await drive(world,worker.id,"prepare",[{name:"actions.delivery.create",input:{requestId:"interrupted",invocationId:"prepare"}}])
  expect(ready.status).toBe(200)
  const stateDir=(sessionById(world,worker.id).run as any).stateDir
  await world.restart()
  await rm(join(world.root,"written"),{recursive:true})
  await rm(join(world.root,"template"),{recursive:true})
  const restored=await expectOk(world,"actions.delivery.create",{requestId:"interrupted",invocationId:"recover-after-restart"})
  expect(restored).toEqual(ready.body)
  await expectOk(world,"sessions.revive",{id:worker.id})
  const answers=await drive(world,worker.id,"resume",[
    {name:"actions.delivery.move",input:{invocationId:"resume-move"}},
    {name:"actions.review.spawn",input:{key:"restart-child",brief:"Implement remaining chunk",invocationId:"restart-child"}},
  ])
  expect(answers.map(answer=>answer.status)).toEqual([200,200])
  expect((sessionById(world,worker.id).run as any).stateDir).toBe(stateDir)
  expect(liveSessions(world)).toHaveLength(2)
},45_000)

test("a worker moves into an already-active destination installed from source, without stations.load or a creation policy, keeping identity and custody",async()=>{
  const world=await openWorld()
  // The ordinary case: this copy declares no `creation` block at all, so it has no create tool and no receipt to fall back on.
  await install(world,join(world.stationsRoot,"delivery"),"delivery")
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:"existing",brief:"Continue into the standing review station"})
  const before=sessionById(world,worker.id)
  // The destination's ordinary source exists but has not been activated by a hosting pass yet.
  await install(world,join(world.stationsRoot,"review"),"review")
  const [tools0,unnamed,absent,inactive]=await drive(world,worker.id,"refusals",[
    {name:"tools"},
    {name:"actions.delivery.move",input:{}},
    {name:"actions.delivery.move",input:{id:"nowhere"}},
    {name:"actions.delivery.move",input:{id:"review"}},
  ])
  expect(JSON.stringify(tools0.body)).toContain("actions.delivery.move")
  expect(JSON.stringify(tools0.body)).not.toContain("actions.delivery.create")
  expect(unnamed.status).not.toBe(200)
  expect(JSON.stringify(unnamed.body)).toContain("name an active destination station id")
  expect(absent.status).not.toBe(200)
  expect(inactive.status).not.toBe(200)
  expect(JSON.stringify(inactive.body)).toContain("not running")
  expect(sessionById(world,worker.id)).toMatchObject({stationId:"delivery",token:before.token,lifecycleOwner:before.lifecycleOwner})
  await world.host.tick()
  expect(await expectOk(world,"actions.review.inspect")).toMatchObject({stationId:"review"})
  const [moved,tools]=await drive(world,worker.id,"continue",[
    {name:"actions.delivery.move",input:{id:"review"}},
    {name:"tools"},
  ])
  expect(moved.status).toBe(200)
  expect(moved.body).toEqual({id:worker.id,stationId:"review"})
  expect(JSON.stringify(tools.body)).not.toContain("actions.delivery.move")
  expect(JSON.stringify(tools.body)).toContain("actions.review.spawn")
  expect(JSON.stringify(tools.body)).toContain("actions.review.move")
  const after=sessionById(world,worker.id)
  expect(after).toMatchObject({stationId:"review",token:before.token,lifecycleOwner:{stationId:"review"}})
  expect(after.run).toMatchObject({kind:"conversation",program:"delivery-peer",stateDir:(before.run as any).stateDir})
  expect(JSON.stringify(await expectOk(world,"sessions.transcript",{id:worker.id}))).toContain("refusals")
  expect((await expectOk(world,"actions.delivery.inspect")).activationReceipt).toBeNull()
  expect(exists(join(world.root,"written"))).toBe(false)
  expect(liveSessions(world)).toHaveLength(1)
  await handedOver(world,worker.id,"delivery","review")
  await expectOk(world,"sessions.archive",{id:worker.id})
  await expect(stat(join(world.root,"authored","review","resources",worker.id))).rejects.toMatchObject({code:"ENOENT"})
},30_000)

for (const failure of ["partial source", "activation throws"]) test(`a worker cannot route after ${failure}`,async()=>{
  const world=await openWorld()
  await install(world,join(world.root,"template"),"review")
  await writeFile(join(world.root,"template","tend.station.ts"),failure==="partial source"?"export default (":"throw new Error('authored activation unavailable'); export default {}")
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:"failure",brief:"Inspect refused activation",invocationId:"start"})
  const answers=await drive(world,worker.id,"failure",[
    {name:"actions.delivery.create",input:{requestId:"bad-source",invocationId:"bad-create"}},
    {name:"actions.delivery.move",input:{invocationId:"bad-move"}},
  ])
  expect(answers.every(answer=>answer.status!==200)).toBe(true)
  expect(sessionById(world,worker.id).stationId).toBe("delivery")
  expect((await expectOk(world,"actions.delivery.inspect")).activationReceipt).toBeNull()
  expect(liveSessions(world)).toHaveLength(1)
},30_000)


test("a child accepted before resource setup failed is recovered, and concurrent retry does not spawn twice",async()=>{
  const world=await openWorld()
  await install(world,join(world.stationsRoot,"chunks"),"chunks")
  await world.host.tick()
  const resources=join(world.root,"authored","chunks","resources")
  await mkdir(join(world.root,"authored","chunks"),{recursive:true})
  await writeFile(resources,"temporarily unavailable resource directory")
  const input={key:"partial",brief:"Implement the recoverable chunk"}
  const refused=await rpc(world,"actions.chunks.spawn",{...input,invocationId:"setup-fails"})
  expect(refused.status).not.toBe(200)
  const accepted=liveSessions(world)[0]!
  expect(accepted).toBeDefined()
  expect((await expectOk(world,"actions.chunks.inspect")).children[0].status).toBe("pending")
  await rm(resources)
  await world.restart()
  const recovered=await Promise.all(["recover-a","recover-b"].map(invocationId=>expectOk(world,"actions.chunks.spawn",{...input,invocationId})))
  expect(recovered.map(result=>result.id)).toEqual([accepted.id,accepted.id])
  expect(liveSessions(world)).toHaveLength(1)
  expect(await readFile(join(resources,accepted.id,"brief.txt"),"utf8")).toBe(input.brief)
  expect((await expectOk(world,"actions.chunks.inspect")).children[0]).toMatchObject({sessionId:accepted.id,status:"spawned"})
  expect((await rpc(world,"actions.chunks.spawn",{...input,brief:"Unrelated replacement brief",invocationId:"different-intent"})).status).not.toBe(200)
},30_000)

test("removing a historical creation refuses a later source edit",async()=>{
  const world=await openWorld()
  await install(world,join(world.root,"template"),"review")
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  await expectOk(world,"actions.delivery.create",{requestId:"guard",invocationId:"create"})
  const edited=join(world.stationsRoot,"review","human-notes.md")
  await writeFile(edited,"A later owner's source must survive.")
  expect((await rpc(world,"actions.delivery.remove",{invocationId:"remove-edited"})).status).not.toBe(200)
  expect(await readFile(edited,"utf8")).toBe("A later owner's source must survive.")
},30_000)

test("cleanup refuses while another authored generation owns resource setup, then retries without an orphan", async () => {
  const world = await openWorld()
  await install(world, join(world.stationsRoot, "chunks"), "chunks")
  await world.host.tick()
  const child = await expectOk(world, "actions.chunks.spawn", { key: "custody", brief: "Keep resource ownership", invocationId: "start" })
  const directory = join(world.root, "authored", "chunks")
  const { deliveryState } = await import("../../examples/stations/delivery-workflow/state")
  const previousGeneration = deliveryState(join(directory, "delivery.json"))
  let admitted!: () => void, release!: () => void
  const entered = new Promise<void>(resolve => { admitted = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const outstanding = previousGeneration.exclusive(async () => { admitted(); await gate })
  await entered
  try {
    const refused = await rpc(world, "sessions.archive", { id: child.id })
    expect(refused.status).not.toBe(200)
    expect(await readFile(join(directory, "resources", child.id, "brief.txt"), "utf8")).toBe("Keep resource ownership")
  } finally { release(); await outstanding }
  await expectOk(world, "sessions.archive", { id: child.id })
  expect(liveSessions(world)).toHaveLength(0)
  await expect(stat(join(directory, "resources", child.id))).rejects.toMatchObject({ code: "ENOENT" })
}, 30_000)

test("ordinary reload keeps a previous authored operation exclusive until it settles", async () => {
  const world = await openWorld()
  const directory = join(world.stationsRoot, "chunks")
  await install(world, directory, "chunks")
  const entry = join(directory, "tend.station.ts")
  const entered = join(world.root, "operation-entered"), release = join(world.root, "operation-release")
  const original = (await readFile(entry, "utf8")).replace(/\nexport default defineStation\([\s\S]*$/, "")
  // An ordinary authored operation holds its store across asynchronous external work.
  // The real SDK and daemon are neither replaced nor intercepted.
  const source = `${original}
import { deliveryState } from './source/state'
import { writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
const state = deliveryState(${JSON.stringify(join(world.root, "authored", "chunks", "delivery.json"))})
export default { ...base, actions: { ...base.actions, holdResources: {
  description: 'Finish an outstanding authored resource operation', input: {},
  async run() {
    return state.exclusive(async (current, save) => {
      await writeFile(${JSON.stringify(entered)}, 'entered')
      while (!existsSync(${JSON.stringify(release)})) {
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      current.children[0].result = 'The previous activation finished its resource operation'
      await save()
      return { settled: true }
    })
  }
} } }
`
  await writeFile(entry, source)
  await world.host.tick()
  const first = await expectOk(world, "actions.chunks.spawn", { key: "old", brief: "Original child", invocationId: "original" })
  const outstanding = rpc(world, "actions.chunks.holdResources", { invocationId: "outstanding" })
  await until("old authored operation", () => exists(entered) ? true : undefined)
  try {
    await writeFile(entry, `${source}\n// next ordinary activation\n`)
    await world.host.tick()
    await publicReload(world, "chunks")
    const refused = await rpc(world, "actions.chunks.spawn", { key: "new", brief: "Next child", invocationId: "busy" })
    expect(refused.status).not.toBe(200)
    expect((await rpc(world, "sessions.archive", { id: first.id })).status).not.toBe(200)
    expect(liveSessions(world)).toHaveLength(1)
    expect(await readFile(join(world.root, "authored", "chunks", "resources", first.id, "brief.txt"), "utf8")).toBe("Original child")
  } finally {
    await writeFile(release, "release")
    expect((await outstanding).status).toBe(200)
  }
  const next = await expectOk(world, "actions.chunks.spawn", { key: "new", brief: "Next child", invocationId: "after-settlement" })
  const retried = await expectOk(world, "actions.chunks.spawn", { key: "new", brief: "Next child", invocationId: "repeat" })
  expect(retried.id).toBe(next.id)
  expect(liveSessions(world)).toHaveLength(2)
  const claims = (await expectOk(world, "actions.chunks.inspect")).children
  expect(claims.map((claim: { sessionId: string }) => claim.sessionId)).toEqual([first.id, next.id])
  await expectOk(world, "sessions.archive", { id: first.id })
  await expect(stat(join(world.root, "authored", "chunks", "resources", first.id))).rejects.toMatchObject({ code: "ENOENT" })
}, 30_000)


test("authored Pause aborts a real active conversation despite busy claims and persists admission through restart", async () => {
  const world = await openWorld()
  await install(world, join(world.stationsRoot, "chunks"), "chunks")
  await world.host.tick()
  const child = await expectOk(world, "actions.chunks.spawn", { key: "pause-child", brief: "Await human steering", invocationId: "spawn-pause-child" })
  await expectOk(world, "sessions.prompt", { id: child.id, message: JSON.stringify({ tag: "hold", holdUntilAbort: true }), recall: null })
  await until("worker holds its actual turn", async () => (await observations(world)).some(row => row.id === child.id && row.value.holding) ? true : undefined)
  const { deliveryState } = await import("../../examples/stations/delivery-workflow/state")
  const store = deliveryState(join(world.root, "authored", "chunks", "delivery.json"))
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const busy = store.exclusive(async () => { entered(); await gate })
  await inside
  try {
    const paused = await expectOk(world, "actions.chunks.pause", { invocationId: "pause-active" })
    expect(paused).toMatchObject({ admission: { mode: "paused", generation: 1 }, scope: "observed-station-and-child-claims", sessions: [{ id: child.id, abort: { accepted: true } }] })
    await until("actual peer handled abort", async () => (await observations(world)).some(row => row.id === child.id && row.value.abort) ? true : undefined)
    await until("actual transcript observes idle", async () => (await expectOk(world, "sessions.transcript", { id: child.id })).status === "idle" ? true : undefined)
    expect((await rpc(world, "actions.chunks.spawn", { key: "blocked", brief: "Must not start", invocationId: "blocked-paused" })).status).not.toBe(200)
    expect(liveSessions(world)).toHaveLength(1)
    expect((await expectOk(world, "actions.chunks.inspect")).admission).toEqual({ mode: "paused", generation: 1 })
  } finally { release(); await busy }
  const before = await expectOk(world, "sessions.transcript", { id: child.id })
  await world.restart()
  expect((await expectOk(world, "actions.chunks.inspect")).admission).toEqual({ mode: "paused", generation: 1 })
  expect((await rpc(world, "actions.chunks.spawn", { key: "still-blocked", brief: "No restart admission", invocationId: "blocked-after-restart" })).status).not.toBe(200)
  expect(await expectOk(world, "actions.chunks.resume", { invocationId: "resume-admission" })).toEqual({ admission: { mode: "running", generation: 2 } })
  expect((await expectOk(world, "sessions.transcript", { id: child.id })).items).toEqual(before.items)
  expect((await observations(world)).filter(row => row.id === child.id && row.value.holding)).toHaveLength(1)
  expect(await expectOk(world, "actions.chunks.spawn", { key: "pause-child", brief: "Await human steering", invocationId: "recover-child-after-resume" })).toEqual({ id: child.id })
}, 30_000)


test("Pause reports actual ownership refusal for a claimed child that moved to another station", async () => {
  const world = await openWorld()
  await install(world, join(world.stationsRoot, "source"), "source")
  await install(world, join(world.stationsRoot, "destination"), "destination")
  await world.host.tick()
  const child = await expectOk(world, "actions.source.spawn", { key: "moved", brief: "Continue elsewhere", invocationId: "spawn-moved" })
  await expectOk(world, "sessions.move", { id: child.id, stationId: "destination" })
  await expectOk(world, "sessions.prompt", { id: child.id, message: JSON.stringify({ tag: "moved-hold", holdUntilAbort: true }), recall: null })
  await until("moved peer is holding", async () => (await observations(world)).some(row => row.id === child.id && row.value.tag === "moved-hold") ? true : undefined)
  const paused = await expectOk(world, "actions.source.pause", { invocationId: "pause-old-owner" })
  expect(paused.sessions).toHaveLength(1)
  expect(paused.sessions[0]).toMatchObject({ id: child.id, abort: { accepted: false } })
  expect(paused.sessions[0].abort.error).toBeString()
  expect((await expectOk(world, "sessions.transcript", { id: child.id })).status).toBe("running")
  expect((await observations(world)).some(row => row.id === child.id && row.value.abort)).toBe(false)
  await expectOk(world, "sessions.abort", { id: child.id })
}, 30_000)


test("destination setup is explicit after committed move and captures one policy per request", async () => {
  const world = await openWorld()
  const policy = { model: {provider:"fixture",modelId:"destination"}, instructions:"Review this worker history and report evidence." }
  await install(world,join(world.root,"template"),"review",false,policy)
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  const worker = await expectOk(world,"actions.delivery.spawn",{key:"setup",brief:"Carry this history"})
  const before = sessionById(world,worker.id)
  const [created,moved] = await drive(world,worker.id,"setup-move",[
    {name:"actions.delivery.create",input:{requestId:"setup-create"}},
    {name:"actions.delivery.move"},
  ])
  await until("arrival recorded", async () => {
    const state = await expectOk(world,"actions.review.inspect")
    return state.arrivals?.length === 1 ? true : undefined
  })
  const [pending,configured,replayed] = await drive(world,worker.id,"setup",[
    {name:"actions.review.inspect"},
    {name:"actions.review.setup",input:{id:worker.id,requestId:"setup-one"}},
    {name:"actions.review.setup",input:{id:worker.id,requestId:"setup-one"}},
  ])
  expect([created.status,moved.status,pending.status,configured.status,replayed.status]).toEqual([200,200,200,200,200])
  expect(pending.body.arrivals).toEqual([{sessionId:worker.id}])
  expect(pending.body.setups).toEqual([])
  expect(configured.body).toMatchObject({sessionId:worker.id,requestId:"setup-one",status:"configured",policy})
  expect(replayed.body).toEqual(configured.body)
  expect(sessionById(world,worker.id)).toMatchObject({stationId:"review",token:before.token,lifecycleOwner:{stationId:"review"}})
  expect((sessionById(world,worker.id).run as any).stateDir).toBe((before.run as any).stateDir)
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configure?.modelId === "destination")).toHaveLength(1)
  expect(JSON.stringify(await expectOk(world,"sessions.transcript",{id:worker.id}))).toContain("Carry this history")
  const entry = join(world.stationsRoot,"review","tend.station.ts")
  const revised = {model:{provider:"fixture",modelId:"destination-v2"},instructions:"Reassess with the revised review instructions."}
  await writeFile(entry,(await readFile(entry,"utf8")).replace(JSON.stringify(policy),JSON.stringify(revised)))
  await world.host.tick()
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configure?.modelId==="destination-v2")).toHaveLength(0)
  await publicReload(world,"review")
  const [oldRequest,newRequest] = await drive(world,worker.id,"revised-setup",[
    {name:"actions.review.setup",input:{id:worker.id,requestId:"setup-one"}},
    {name:"actions.review.setup",input:{id:worker.id,requestId:"setup-two"}},
  ])
  expect(oldRequest.body).toEqual(configured.body)
  expect(newRequest.body).toMatchObject({status:"configured",policy:revised})
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configure?.modelId==="destination-v2")).toHaveLength(1)
  const [spawned] = await drive(world,worker.id,"spawn-under-policy",[{name:"actions.review.spawn",input:{key:"new-policy-child",brief:"A distinct task"}}])
  expect(spawned.status).toBe(200)
  const child=spawned.body.id
  expect(child).not.toBe(worker.id)
  await until("spawn applies authored instruction",async()=>(await observations(world)).some(row=>row.id===child&&row.value.brief===`${revised.instructions}\n\nA distinct task`)?true:undefined)
  expect((await expectOk(world,"actions.review.inspect")).arrivals).toEqual([{sessionId:worker.id}])
  expect((await observations(world)).filter(row=>row.id===child&&row.value.configure?.modelId==="destination-v2")).toHaveLength(1)
  expect(liveSessions(world)).toHaveLength(2)
},45_000)


test("arrival failure preserves committed custody and explicit setup recovers a real model refusal", async () => {
  const world=await openWorld()
  const policy={model:{provider:"fixture",modelId:"destination"},instructions:"Read the continued worker history."}
  await install(world,join(world.root,"template"),"review",false,policy)
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:"refusal",brief:"Preserve me"})
  const before=sessionById(world,worker.id)
  await drive(world,worker.id,"create-refusal",[{name:"actions.delivery.create",input:{requestId:"refusal-create"}}])
  const statePath=join(world.root,"authored","review","delivery.json")
  await mkdir(statePath,{recursive:true})
  const [moved]=await drive(world,worker.id,"move-refusal",[{name:"actions.delivery.move"}])
  expect(moved.status).toBe(200)
  await until("arrival failure on destination frame",()=>world.writer.current().stations.find(station=>station.id==="review")?.conditions.some(condition=>condition.kind==="arrival-failing")?true:undefined)
  expect(sessionById(world,worker.id)).toMatchObject({stationId:"review",token:before.token,lifecycleOwner:{stationId:"review"}})
  await rm(statePath,{recursive:true})
  await writeFile(join(world.home,"refuse-model"),"refuse")
  const [refused]=await drive(world,worker.id,"setup-refused",[{name:"actions.review.setup",input:{id:worker.id,requestId:"recover"}}])
  expect(refused.status).not.toBe(200)
  expect(await expectOk(world,"actions.review.inspect")).toMatchObject({setups:[{status:"failed",acceptance:"unknown",sessionId:worker.id}]})
  expect(sessionById(world,worker.id).stationId).toBe("review")
  await rm(join(world.home,"refuse-model"))
  const [retried]=await drive(world,worker.id,"setup-retried",[{name:"actions.review.setup",input:{id:worker.id,requestId:"recover"}}])
  expect(retried.status).toBe(200)
  expect(retried.body).toMatchObject({status:"configured",policy,sessionId:worker.id})
  expect((sessionById(world,worker.id).run as any).stateDir).toBe((before.run as any).stateDir)
  expect(liveSessions(world)).toHaveLength(1)
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configureRefused?.modelId==="destination")).toHaveLength(1)
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configure?.modelId==="destination")).toHaveLength(1)
  expect(await stat(join(world.root,"authored","delivery","resources",worker.id))).toBeDefined()
},45_000)

for (const change of ["move", "reload"] as const) test(`setup held across ${change} cannot configure an obsolete session scope`, async () => {
  const world=await openWorld()
  const policy={model:{provider:"fixture",modelId:"destination"},instructions:"Continue only in the current destination."}
  const directory=join(world.stationsRoot,"review")
  await install(world,directory,"review",false,policy)
  await install(world,join(world.stationsRoot,"other"),"other")
  const entered=join(world.root,"setup-entered"),release=join(world.root,"setup-release")
  const entry=join(directory,"tend.station.ts")
  const source=`import {deliveryFiles} from './source/state'
import {writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
const files={read:deliveryFiles.read,replace:async(path,contents)=>{
  if (path.endsWith('/delivery.json') && JSON.parse(contents).setups?.some(request=>request.status==='requested')) {
    await writeFile(${JSON.stringify(entered)},'entered')
    while (!existsSync(${JSON.stringify(release)})) {
      await new Promise(resolve=>setTimeout(resolve,10))
    }
  }
  await deliveryFiles.replace(path,contents)
}}
${(await readFile(entry,"utf8")).replace(/\nexport default defineStation\([\s\S]*$/, "").replace(/\)\s*$/,", files)\n")}
export default base`
  await writeFile(entry,source)
  await world.host.tick()
  const worker=await expectOk(world,"sessions.spawn",{stationId:"review",displayName:"Existing worker",conversation:{prompt:"Keep history"}})
  expect(await expectOk(world,"actions.review.inspect")).toMatchObject({arrivals:[],setups:[]})
  const pending=rpc(world,"actions.review.setup",{id:worker.id,requestId:"held"})
  await until("setup intent held",()=>exists(entered)?true:undefined)
  try {
    if (change==="move") await expectOk(world,"sessions.move",{id:worker.id,stationId:"other"})
    else {
      await writeFile(entry,`${source}\n// next activation\n`)
      await world.host.tick()
      await publicReload(world,"review")
    }
  } finally {await writeFile(release,"release")}
  expect((await pending).status).not.toBe(200)
  await until("old setup refusal saved",async()=>{
    const state=JSON.parse(await readFile(join(world.root,"authored","review","delivery.json"),"utf8"))
    return state.setups[0]?.status==="failed"?true:undefined
  })
  expect((await observations(world)).filter(row=>row.id===worker.id&&row.value.configure?.modelId==="destination")).toHaveLength(0)
  expect(sessionById(world,worker.id).stationId).toBe(change==="move"?"other":"review")
  expect(liveSessions(world)).toHaveLength(1)
},30_000)


for (const destination of ["absent","incompatible"] as const) test(`authored move to ${destination} destination preserves identity and custody`, async()=>{
  const world=await openWorld()
  const template=join(world.root,"template")
  await install(world,template,"review")
  if(destination==="incompatible") {
    const entry=join(template,"tend.station.ts")
    await writeFile(entry,(await readFile(entry,"utf8")).replace('id:"delivery-peer"','id:"different-program"'))
  }
  await install(world,join(world.stationsRoot,"delivery"),"delivery",true)
  await world.host.tick()
  const worker=await expectOk(world,"actions.delivery.spawn",{key:destination,brief:"Keep this original worker"})
  const before=sessionById(world,worker.id)
  const [created]=await drive(world,worker.id,"route-create",[{name:"actions.delivery.create",input:{requestId:destination}}])
  expect(created.status).toBe(200)
  if(destination==="absent") {await rm(join(world.stationsRoot,"review"),{recursive:true});await world.host.tick()}
  const [refused]=await drive(world,worker.id,"route-refusal",[{name:"actions.delivery.move"}])
  expect(refused.status).not.toBe(200)
  const after=sessionById(world,worker.id)
  expect(after).toMatchObject({stationId:"delivery",token:before.token,lifecycleOwner:before.lifecycleOwner})
  expect((after.run as any).stateDir).toBe((before.run as any).stateDir)
  expect(await stat(join(world.root,"authored","delivery","resources",worker.id))).toBeDefined()
  expect(liveSessions(world)).toHaveLength(1)
},30_000)
