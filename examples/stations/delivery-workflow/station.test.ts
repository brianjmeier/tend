import { testClock } from "../../../packages/protocol/src/test-clock"
import { test, expect } from "bun:test"
import { mkdtemp, rm, writeFile, readFile, stat, mkdir } from "node:fs/promises"
import { local, type Tend, type ActionProps } from "tend"
import { pi } from "tend/agents"
import { conversationTestKit, agentCaller } from "tend/testing"
import { acceptanceTerminal } from "../../../tests/acceptance/terminal"
import { deliveryStation, type DeliveryOptions } from "./station"
import { deliveryFiles, type DeliveryFiles } from "./state"
import { tmpdir } from "node:os"
import { join } from "node:path"

const props: ActionProps = { machine: "local", id: "steering", title: "Steering", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: {kind:"user"}, checked: null, agentChoice: { kind: "not-requested" } }
const setup = async (builder = false, files: DeliveryFiles = deliveryFiles, policy?: DeliveryOptions["setup"]) => {
  let nextId = 0
  const root = await mkdtemp(join(tmpdir(), "tend-delivery-steering-test-"))
  if (builder) { await mkdir(join(root, "template")); await writeFile(join(root, "template", "tend.station.ts"), "export default {}") }
  const clock = testClock({ startsAt: 0 })
  const station = deliveryStation({newId: () => `child-${++nextId}`, clock: { now: clock.now, ...clock.timers }, id:props.id,stateDirectory:root,setup:policy,
    ...(builder ? {creation:{templateDirectory:join(root,"template"),sourceDirectory:join(root,"written"),stationsRoot:join(root,"stations"),destinationName:"review",stationId:"review"}} : {}),
    machine:local({terminal:acceptanceTerminal({home:root}),agent:pi()})},files)
  return { root, station, clock, run: async (name:string,tend:Tend,input:unknown={},ctx=props) => station.actions![name]!.run(tend,input as never,ctx) }
}

test("Pause closes admission before awaiting abort and records each actual result without claiming all work settled", async () => {
  const fixture = await setup()
  let release!:()=>void
  const gate = new Promise<void>(resolve=>{release=resolve})
  const calls:string[]=[]
  const firstAbort = Promise.withResolvers<void>()
  const bothAborts = Promise.withResolvers<void>()
  let pending: Promise<unknown> | undefined
  const tend = {sessions:{abort:async(id:string)=>{calls.push(id);if(calls.length===1)firstAbort.resolve();if(calls.length===2)bothAborts.resolve();await gate;if(id==='moved')throw new Error('no longer owned')},transcript:async({id}:{id:string})=>({status:id==='busy'?'running':'idle',held:true,revision:3,epoch:1})}} as unknown as Tend
  try {
    pending=fixture.run('pause',tend,{}, {...props,sessions:['busy','moved'].map(id=>({id,callsign:`called-${id}`,identityRevision:0, asks: [],displayName:id,alive:true,machine:'local',conversation:{program:'pi',status:'running',revision:1,epoch:1,pendingRequests:0, asks: { waiting: 0, open: 0 }}}))})
    void pending.catch(() => {})
    await firstAbort.promise
    await fixture.clock.advance(5)
    await bothAborts.promise
    expect([...calls].sort()).toEqual(['busy','moved'])
    await expect(fixture.run('spawn',tend,{key:'blocked',brief:'no'})).rejects.toThrow('paused')
    release()
    const result=await pending
    expect(result).toMatchObject({admission:{mode:'paused'},scope:'observed-station-and-child-claims',sessions:[{id:'busy',abort:{accepted:true},observed:{status:'running'}},{id:'moved',abort:{accepted:false,error:'no longer owned'}}]})
    expect(result).not.toHaveProperty('settled')
  } finally {release();await pending?.catch(() => {});await rm(fixture.root,{recursive:true,force:true})}
})

test("a spawn accepted after Pause and Resume keeps its identity, is aborted, and cannot continue setup", async()=>{
  const fixture=await setup(),kit=conversationTestKit()
  let accept!:()=>void,entered!:()=>void
  const gate=new Promise<void>(resolve=>{accept=resolve}),inside=new Promise<void>(resolve=>{entered=resolve})
  let pending: Promise<unknown> | undefined
  const tend={sessions:{...kit.sessions,spawn:async(input:Parameters<typeof kit.sessions.spawn>[0])=>{entered();await gate;return kit.sessions.spawn(input)}}} as unknown as Tend
  try {
    pending=fixture.run('spawn',tend,{key:'late',brief:'bounded'})
    void pending.catch(() => {})
    await inside
    await fixture.run('pause',tend)
    await fixture.run('resume',tend)
    accept()
    await expect(pending).rejects.toThrow('admission changed')
    expect(kit.conversations).toHaveLength(1)
    expect(kit.conversations[0]!.aborts).toBe(1)
    const inspected=await fixture.run('inspect',tend) as {children:Array<{sessionId?:string}>}
    expect(inspected.children[0]!.sessionId).toBe(kit.conversations[0]!.id)
    expect(await fixture.run('spawn',tend,{key:'late',brief:'bounded'})).toEqual({id:kit.conversations[0]!.id})
    expect(kit.conversations).toHaveLength(1)
  }finally{accept();await pending?.catch(() => {});await rm(fixture.root,{recursive:true,force:true})}
})


test("Pause catches an accepted child absent from its earlier station props", async () => {
  const fixture = await setup(), kit = conversationTestKit()
  const tend = { sessions: kit.sessions } as unknown as Tend
  try {
    const child = await fixture.run('spawn', tend, { key: 'accepted', brief: 'own child' }) as {id:string}
    const paused = await fixture.run('pause', tend) as {sessions:Array<{id:string;abort:unknown}>}
    expect(paused.sessions).toMatchObject([{id:child.id,abort:{accepted:true}}])
    expect(kit.conversations[0]!.aborts).toBe(1)
  } finally { await rm(fixture.root,{recursive:true,force:true}) }
})


test("Pause while an accepted identity save is held is caught by the child's post-save check", async () => {
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let held = false
  const files: DeliveryFiles = {
    read: deliveryFiles.read,
    async replace(path, contents) {
      if (!held && path.endsWith('/delivery.json') && JSON.parse(contents).children.some((child: {sessionId?:string}) => child.sessionId)) {
        held = true
        entered()
        await gate
      }
      await deliveryFiles.replace(path, contents)
    },
  }
  const fixture = await setup(false, files), kit = conversationTestKit()
  const tend = { sessions: kit.sessions } as unknown as Tend
  let pending: Promise<unknown> | undefined
  try {
    pending = fixture.run('spawn',tend,{key:'held-save',brief:'bounded'})
    void pending.catch(()=>{})
    await inside
    const paused = await fixture.run('pause',tend) as {sessions:unknown[]}
    expect(paused.sessions).toEqual([])
    await fixture.run('resume',tend)
    release()
    await expect(pending).rejects.toThrow('admission changed')
    expect(kit.conversations[0]!.aborts).toBe(1)
    const id = kit.conversations[0]!.id
    expect(JSON.parse(await readFile(join(fixture.root,'delivery.json'),'utf8')).children[0].sessionId).toBe(id)
    await expect(stat(join(fixture.root,'resources',id))).rejects.toMatchObject({code:'ENOENT'})
  } finally { release(); await pending?.catch(()=>{}); await rm(fixture.root,{recursive:true,force:true}) }
})


test("Pause guards creation and movement while an accepted activation receipt remains recoverable", async () => {
  const fixture = await setup(true)
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let loads = 0, moves = 0, pending: Promise<unknown> | undefined
  const tend = { stations:{ load:async()=>{ loads += 1; entered(); await gate; return {stationId:'review',requestId:'accepted'} } }, sessions:{move:async()=>{moves+=1}} } as unknown as Tend
  try {
    pending = fixture.run('create',tend,{requestId:'accepted'})
    void pending.catch(()=>{})
    await inside
    await fixture.run('pause',tend)
    await expect(fixture.run('create',tend,{requestId:'blocked'})).rejects.toThrow('paused')
    await expect(fixture.run('move',tend,{}, {...props,caller:agentCaller('worker')})).rejects.toThrow('paused')
    expect(loads).toBe(1)
    expect(moves).toBe(0)
    await fixture.run('resume',tend)
    release()
    await expect(pending).rejects.toThrow('admission changed')
    expect(await fixture.run('inspect',tend)).toMatchObject({activationReceipt:{stationId:'review',requestId:'accepted'}})
  } finally { release(); await pending?.catch(()=>{}); await rm(fixture.root,{recursive:true,force:true}) }
})


test("an intent paused before SDK dispatch can be retried after Resume without a false accepted claim", async () => {
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let held = false
  const files: DeliveryFiles = {
    read: deliveryFiles.read,
    async replace(path, contents) {
      if (!held && path.endsWith('/delivery.json') && JSON.parse(contents).children.length === 1) {
        held = true; entered(); await gate
      }
      await deliveryFiles.replace(path, contents)
    },
  }
  const fixture = await setup(false, files), kit = conversationTestKit()
  const tend = {sessions:kit.sessions} as unknown as Tend
  let pending:Promise<unknown> | undefined
  try {
    pending = fixture.run('spawn',tend,{key:'before-dispatch',brief:'retry this intent'})
    void pending.catch(()=>{})
    await inside
    await fixture.run('pause',tend)
    await fixture.run('resume',tend)
    release()
    await expect(pending).rejects.toThrow('admission changed')
    expect(kit.conversations).toHaveLength(0)
    expect(await fixture.run('inspect',tend)).toMatchObject({children:[]})
    await fixture.run('spawn',tend,{key:'before-dispatch',brief:'retry this intent'})
    expect(kit.conversations).toHaveLength(1)
  } finally {release();await pending?.catch(()=>{});await rm(fixture.root,{recursive:true,force:true})}
})


for (const abortRefused of [false, true]) test(`a rejected accepted-ID save retains cancellation custody and failures (abort refused: ${abortRefused})`, async () => {
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const diskError = new Error('accepted identity disk unavailable')
  const files: DeliveryFiles = {
    read: deliveryFiles.read,
    async replace(path, contents) {
      if (path.endsWith('/delivery.json') && JSON.parse(contents).children.some((child:{sessionId?:string})=>child.sessionId)) {
        entered(); await gate; throw diskError
      }
      await deliveryFiles.replace(path,contents)
    },
  }
  const fixture = await setup(false,files), kit = conversationTestKit()
  let abortCalls = 0
  const abortError = new Error('actual abort refused')
  const tend = {sessions:{...kit.sessions,abort:async(id:string)=>{abortCalls+=1;if(abortRefused)throw abortError;await kit.sessions.abort(id)}}} as unknown as Tend
  let pending:Promise<unknown> | undefined
  try {
    pending = fixture.run('spawn',tend,{key:'save-failed',brief:'keep custody'})
    void pending.catch(()=>{})
    await inside
    expect(await fixture.run('pause',tend)).toMatchObject({sessions:[]})
    release()
    const failure = await pending.catch(error=>error)
    expect(abortCalls).toBe(1)
    if (!(failure instanceof AggregateError)) throw failure
    expect(failure.errors).toContain(diskError)
    expect(failure.message).toContain(kit.conversations[0]!.id)
    expect(failure.message).toContain('admission changed')
    if (abortRefused) expect(failure.errors).toContain(abortError)
    else expect(kit.conversations[0]!.aborts).toBe(1)
  } finally {release();await pending?.catch(()=>{});await rm(fixture.root,{recursive:true,force:true})}
})

test("a reconciled actual identity obeys the same held-save cancellation ordering", async () => {
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let held = false
  const files: DeliveryFiles = {
    read: deliveryFiles.read,
    async replace(path, contents) {
      if (!held && path.endsWith('/delivery.json') && JSON.parse(contents).children.some((child:{sessionId?:string})=>child.sessionId)) {
        held=true;entered();await gate
      }
      await deliveryFiles.replace(path,contents)
    },
  }
  const fixture = await setup(false,files), kit = conversationTestKit()
  const tend = {sessions:kit.sessions} as unknown as Tend
  const lostAnswer = {sessions:{...kit.sessions,spawn:async(input:Parameters<typeof kit.sessions.spawn>[0])=>{await kit.sessions.spawn(input);throw new Error('SDK answer lost')}}} as unknown as Tend
  let pending:Promise<unknown> | undefined
  try {
    await expect(fixture.run('spawn',lostAnswer,{key:'reconcile',brief:'preserve identity'})).rejects.toThrow('SDK answer lost')
    const claim = (await fixture.run('inspect',tend) as {children:Array<{displayName:string}>}).children[0]!
    const id = kit.conversations[0]!.id
    pending = fixture.run('spawn',tend,{key:'reconcile',brief:'preserve identity'},{...props,sessions:[{id, callsign: `called-${id}`, identityRevision: 0, asks: [],displayName:claim.displayName,alive:true,machine:'local'}]})
    void pending.catch(()=>{})
    await inside
    expect(await fixture.run('pause',tend)).toMatchObject({sessions:[]})
    await fixture.run('resume',tend)
    release()
    await expect(pending).rejects.toThrow('admission changed')
    expect(kit.conversations).toHaveLength(1)
    expect(kit.conversations[0]!.aborts).toBe(1)
    expect(JSON.parse(await readFile(join(fixture.root,'delivery.json'),'utf8')).children[0].sessionId).toBe(id)
  } finally {release();await pending?.catch(()=>{});await rm(fixture.root,{recursive:true,force:true})}
})

test("an older Pause cannot abort a fresh child admitted after Resume", async () => {
  let entered!: () => void, release!: () => void
  const inside = new Promise<void>(resolve => { entered = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let held = false
  const files: DeliveryFiles = {
    replace: deliveryFiles.replace,
    async read(path) {
      if (!held && path.endsWith('/delivery.json')) { held=true;entered();await gate }
      return deliveryFiles.read(path)
    },
  }
  const fixture = await setup(false,files), kit = conversationTestKit()
  const tend = {sessions:kit.sessions} as unknown as Tend
  let pending:Promise<unknown> | undefined
  try {
    pending = fixture.run('pause',tend)
    void pending.catch(()=>{})
    await inside
    await fixture.run('resume',tend)
    const child = await fixture.run('spawn',tend,{key:'fresh-generation',brief:'new admitted work'}) as {id:string}
    release()
    const result = await pending
    expect(kit.conversations[0]!.aborts).toBe(0)
    expect(result).toMatchObject({admission:{mode:'running',generation:2},requestedGeneration:1,sessions:[{id:child.id,abort:{accepted:false}}]})
    expect(JSON.stringify(result)).toContain('superseded')
  } finally {release();await pending?.catch(()=>{});await rm(fixture.root,{recursive:true,force:true})}
})


test("a claim-read failure cannot prevent abort of known station conversations", async () => {
  const files: DeliveryFiles = {
    replace: deliveryFiles.replace,
    read: path => path.endsWith('/delivery.json') ? Promise.reject(new Error('claims unreadable')) : deliveryFiles.read(path),
  }
  const fixture = await setup(false,files), kit = conversationTestKit()
  const child = await kit.sessions.spawn({displayName:'known conversation',conversation:{keepAlive:false,prompt:'bounded'}})
  const tend = {sessions:kit.sessions} as unknown as Tend
  try {
    const result = await fixture.run('pause',tend,{}, {...props,sessions:[{id:child.id,callsign:`called-${child.id}`,identityRevision:0, asks: [],displayName:'known conversation',alive:true,machine:'local',conversation:{program:'pi',status:'running',revision:1,epoch:1,pendingRequests:0, asks: { waiting: 0, open: 0 }}}]})
    expect(kit.conversations[0]!.aborts).toBe(1)
    expect(result).toMatchObject({admission:{mode:'paused'},claimObservationError:'claims unreadable',sessions:[{id:child.id,abort:{accepted:true}}]})
  } finally {await rm(fixture.root,{recursive:true,force:true})}
})


const reviewPolicy = {model:{provider:"fixture",modelId:"review"},instructions:"Review existing history."}

test("setup retains accepted model history when its final receipt write fails", async () => {
  let fail = true
  const files: DeliveryFiles = {read:deliveryFiles.read,replace:async(path,contents)=>{
    if (fail && path.endsWith("/delivery.json") && JSON.parse(contents).setups?.some((request:any)=>request.status==="configured")) {
      fail=false
      throw new Error("receipt disk unavailable")
    }
    await deliveryFiles.replace(path,contents)
  }}
  const fixture = await setup(false,files,reviewPolicy), kit=conversationTestKit()
  const tend={sessions:{...kit.sessions,transcript:async({id}:{id:string})=>kit.get(id).glance}} as unknown as Tend
  try {
    const worker=await kit.sessions.spawn({displayName:"Existing worker",conversation:{keepAlive:false,prompt:"History"}})
    await expect(fixture.run("setup",tend,{id:worker.id,requestId:"accepted"})).rejects.toThrow("Configuration accepted")
    expect(kit.conversations[0]!.configures).toEqual([{setting:"model",value:`${reviewPolicy.model.provider}/${reviewPolicy.model.modelId}`}])
    expect(await fixture.run("inspect",tend)).toMatchObject({setups:[{sessionId:worker.id,status:"requested"}]})
    expect(await fixture.run("setup",tend,{id:worker.id,requestId:"accepted"})).toMatchObject({status:"configured",policy:reviewPolicy})
    expect(kit.conversations).toHaveLength(1)
    expect(kit.conversations[0]!.aborts).toBe(0)
    expect(kit.conversations[0]!.prompts).toEqual([{message:"History",recall:null}])
  } finally {await rm(fixture.root,{recursive:true,force:true})}
})

test("Pause during setup intent persistence prevents model dispatch", async () => {
  let release!:()=>void,entered!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve}),inside=new Promise<void>(resolve=>{entered=resolve})
  let held=false,pending:Promise<unknown>|undefined
  const files:DeliveryFiles={read:deliveryFiles.read,replace:async(path,contents)=>{
    if (!held && path.endsWith("/delivery.json") && JSON.parse(contents).setups?.length) {held=true;entered();await gate}
    await deliveryFiles.replace(path,contents)
  }}
  const fixture=await setup(false,files,reviewPolicy),kit=conversationTestKit(),tend={sessions:{...kit.sessions,transcript:async({id}:{id:string})=>kit.get(id).glance}} as unknown as Tend
  try {
    const worker=await kit.sessions.spawn({displayName:"Existing worker",conversation:{keepAlive:false}})
    pending=fixture.run("setup",tend,{id:worker.id,requestId:"held"});void pending.catch(()=>{})
    await inside
    await fixture.run("pause",tend)
    await fixture.run("resume",tend)
    release()
    await expect(pending).rejects.toThrow("admission changed")
    expect(kit.conversations[0]!.configures).toEqual([])
    expect(await fixture.run("inspect",tend)).toMatchObject({setups:[{status:"failed",acceptance:"unknown"}]})
  }finally{release();await pending?.catch(()=>{});await rm(fixture.root,{recursive:true,force:true})}
})

for (const failure of ["Configuration receipt reconciliation failed", "Configuration acknowledgement transport lost"]) test(`a model effect followed by ${failure} remains an explicit failure with unknown acceptance`, async () => {
  const fixture=await setup(false,deliveryFiles,reviewPolicy),kit=conversationTestKit()
  let reject=true
  const tend={sessions:{...kit.sessions,
    transcript:async({id}:{id:string})=>kit.get(id).glance,
    configure:async(input:Parameters<typeof kit.sessions.configure>[0])=>{
      await kit.sessions.configure(input)
      if(reject){reject=false;throw new Error(failure)}
    },
  }} as unknown as Tend
  try {
    const worker=await kit.sessions.spawn({displayName:"Continued worker",conversation:{keepAlive:false,prompt:"Preserve this history"}})
    await expect(fixture.run("setup",tend,{id:worker.id,requestId:"ambiguous"})).rejects.toThrow(failure)
    expect(kit.get(worker.id).glance.model).toBe("fixture/review")
    expect(await fixture.run("inspect",tend)).toMatchObject({setups:[{sessionId:worker.id,requestId:"ambiguous",status:"failed",acceptance:"unknown",error:failure}]})
    expect(await fixture.run("setup",tend,{id:worker.id,requestId:"ambiguous"})).toMatchObject({sessionId:worker.id,status:"configured",acceptance:"accepted",policy:reviewPolicy})
    expect(kit.get(worker.id).configures).toEqual([{setting:"model",value:`${reviewPolicy.model.provider}/${reviewPolicy.model.modelId}`},{setting:"model",value:`${reviewPolicy.model.provider}/${reviewPolicy.model.modelId}`}])
    expect(kit.conversations).toHaveLength(1)
    expect(kit.get(worker.id).aborts).toBe(0)
    expect(kit.get(worker.id).prompts).toEqual([{message:"Preserve this history",recall:null}])
  } finally {await rm(fixture.root,{recursive:true,force:true})}
})

const worker: ActionProps = {...props, caller:agentCaller("worker")}

test("move continues the worker into an already-active destination named by id without a creation receipt", async () => {
  const fixture = await setup(true)
  const moves: Array<[string, string]> = []
  const tend = { stations:{ load:async()=>{ throw new Error("an existing destination is never created again") } }, sessions:{ move:async(id:string,stationId:string)=>{ moves.push([id,stationId]) } } } as unknown as Tend
  try {
    expect(await fixture.run("move",tend,{id:"review"},worker)).toEqual({id:"worker",stationId:"review"})
    expect(moves).toEqual([["worker","review"]])
    expect(await fixture.run("inspect",tend)).toMatchObject({activationReceipt:null,children:[],source:{retained:false}})
    await expect(fixture.run("move",tend,{id:"review"})).rejects.toThrow("invoke it from that worker")
    expect(moves).toHaveLength(1)
  } finally { await rm(fixture.root,{recursive:true,force:true}) }
})

test("move without a destination id still requires this station's creation receipt and then uses it", async () => {
  const fixture = await setup(true)
  const moves: Array<[string, string]> = []
  const tend = { stations:{ load:async()=>({stationId:"review",requestId:"created"}) }, sessions:{ move:async(id:string,stationId:string)=>{ moves.push([id,stationId]) } } } as unknown as Tend
  try {
    await expect(fixture.run("move",tend,{},worker)).rejects.toThrow("Create and activate")
    expect(moves).toEqual([])
    await fixture.run("create",tend,{requestId:"created"})
    expect(await fixture.run("move",tend,{},worker)).toEqual({id:"worker",stationId:"review"})
    expect(moves).toEqual([["worker","review"]])
  } finally { await rm(fixture.root,{recursive:true,force:true}) }
})

for (const refusal of ['The station "later" is not running.', 'a conversation moves only between stations declaring the same machine and agent program.']) test(`move reports the daemon's refusal (${refusal.slice(0, 24)}…) without recording a destination`, async () => {
  const fixture = await setup(true)
  let attempts = 0
  const tend = { sessions:{ move:async()=>{ attempts += 1; throw new Error(refusal) } } } as unknown as Tend
  try {
    await expect(fixture.run("move",tend,{id:"later"},worker)).rejects.toThrow(refusal)
    expect(attempts).toBe(1)
    expect(await fixture.run("inspect",tend)).toMatchObject({activationReceipt:null,children:[]})
    await expect(fixture.run("move",tend,{},worker)).rejects.toThrow("Create and activate")
    expect(attempts).toBe(1)
  } finally { await rm(fixture.root,{recursive:true,force:true}) }
})

test("a copy without a creation policy still offers move: by id it continues the worker, without an id it refuses honestly", async () => {
  const fixture = await setup(false)
  const moves: Array<[string, string]> = []
  const tend = { sessions:{ move:async(id:string,stationId:string)=>{ moves.push([id,stationId]) } } } as unknown as Tend
  try {
    expect(Object.keys(fixture.station.actions!)).not.toContain("create")
    expect(await fixture.run("move",tend,{id:"review"},worker)).toEqual({id:"worker",stationId:"review"})
    expect(moves).toEqual([["worker","review"]])
    await expect(fixture.run("move",tend,{},worker)).rejects.toThrow("name an active destination station id")
    await expect(fixture.run("move",tend,{id:"review"})).rejects.toThrow("invoke it from that worker")
    expect(moves).toHaveLength(1)
    expect(await fixture.run("inspect",tend)).toMatchObject({activationReceipt:null,children:[],source:null})
  } finally { await rm(fixture.root,{recursive:true,force:true}) }
})
