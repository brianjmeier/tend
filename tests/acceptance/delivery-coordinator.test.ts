import { afterEach, expect, test } from "bun:test"
import { cp, writeFile, rm, readFile } from "node:fs/promises"
import { join } from "node:path"
import { closeWorlds, openWorld, installTerminal, expectOk, rpc, until, type World } from "./world"

afterEach(closeWorlds)

test("real hosting frames a refused coordinator helper without aborting reconciliation", async () => {
  const world = await openWorld()
  const directory = join(world.stationsRoot, "coordinator")
  const terminal = await installTerminal(world, directory)
  await cp(join(import.meta.dir,"../../examples/stations/delivery-workflow"),join(world.stationsRoot,"delivery-workflow"),{
    recursive:true,filter:path=>!path.endsWith(".test.ts")&&!path.endsWith(".test.tsx"),
  })
  await writeFile(join(directory,"tend.station.ts"),`import { deliveryStation } from '../delivery-workflow/station'
import { deliveryFiles } from '../delivery-workflow/state'
import { local } from 'tend'
${terminal.import}
export default deliveryStation({newId:()=>crypto.randomUUID(),clock:{ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },id:'coordinator',stateDirectory:${JSON.stringify(join(world.root,"coordinator-state"))},machine:local({terminal:${terminal.terminal}})}, deliveryFiles)
`)
  await world.host.tick()
  expect(world.writer.current().stations.find(station => station.id === "dir:coordinator")).toMatchObject({
    title: "coordinator",
    conditions: [{ kind: "reload-failing", detail: expect.stringContaining('imports "../delivery-workflow/state", which resolves outside that station') }],
  })
  expect(world.host.declaredFacts("coordinator")).toBeUndefined()
},30_000)


test("self-contained coordinator helpers survive real capture, activation and restart without external source", async () => {
  const world=await openWorld()
  const directory=join(world.stationsRoot,"coordinator")
  const terminal=await installTerminal(world,directory)
  const external=join(world.stationsRoot,"delivery-workflow")
  await cp(join(import.meta.dir,"../../examples/stations/delivery-workflow"),external,{recursive:true})
  await cp(join(import.meta.dir,"../../examples/stations/delivery-coordinator/lib"),join(directory,"lib"),{recursive:true})
  await writeFile(join(directory,"tend.station.ts"),`import {deliveryStation} from './lib/delivery/station'
import {deliveryFiles} from './lib/delivery/state'
import {local} from 'tend'
${terminal.import}
export default deliveryStation({newId:()=>crypto.randomUUID(),clock:{ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },id:'coordinator',stateDirectory:${JSON.stringify(join(world.root,"coordinator-state"))},machine:local({terminal:${terminal.terminal}})}, deliveryFiles)
`)
  await world.host.tick()
  expect(await expectOk(world,"actions.coordinator.inspect")).toMatchObject({stationId:"coordinator",admission:{mode:"running"}})
  await expectOk(world,"actions.coordinator.pause")
  await rm(external,{recursive:true})
  await world.restart()
  expect(await expectOk(world,"actions.coordinator.inspect")).toMatchObject({stationId:"coordinator",admission:{mode:"paused"}})
  expect(await expectOk(world,"actions.coordinator.resume")).toMatchObject({admission:{mode:"running"}})
},30_000)


const units = [
  {id:"WF-01.1",brief:"Implement the bounded worker fixture",dependsOn:[],paths:["backend"],evidenceRequirements:["Report the focused test command and result"]},
  {id:"WF-01.2",brief:"Use the reviewed worker fixture",dependsOn:["WF-01.1"],paths:["frontend"],evidenceRequirements:["Link independent review evidence"]},
]
const coordinatorCapabilitySection = `sessionCapabilities: { forSession(session, ctx) {
  if (!ctx.sessions.some(candidate => candidate.id === session.id && candidate.conversation)) return []
  return [{ resources: ['@action'], operations: [
    'actions.coordinator.claimUnit', 'actions.coordinator.submitWork',
    'actions.coordinator.claimReview', 'actions.coordinator.reviewWork',
  ] }]
} }`
const installCoordinator = async (world:World, definitions=units) => {
  const directory=join(world.stationsRoot,"coordinator"),terminal=await installTerminal(world,directory)
  await cp(join(import.meta.dir,"../../examples/stations/delivery-coordinator"),directory,{recursive:true,filter:path=>!path.endsWith(".test.ts")})
  const entry=join(directory,"tend.station.ts")
  await writeFile(entry,`import {coordinatorStation} from './station'
import {deliveryFiles} from './lib/delivery/state'
import {defineStation,local} from 'tend'
import {piSessionFileOf,piTransport} from 'tend/agents'
${terminal.import}
const base = coordinatorStation({newId:()=>crypto.randomUUID(),clock:{ now: Date.now, setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },id:'coordinator',stateDirectory:${JSON.stringify(join(world.root,"coordinator-state"))},units:${JSON.stringify(definitions)},machine:local({terminal:${terminal.terminal},agent:{id:'coordinator-peer',transport:piTransport(),command:({stateDir,resume})=>({executable:${JSON.stringify(process.execPath)},args:[${JSON.stringify(join(import.meta.dir,"../../examples/stations/delivery-workflow/tests/worker-peer.ts"))},'--session',piSessionFileOf(stateDir,resume)],env:{DELIVERY_TEST_HOME:${JSON.stringify(world.home)}}})}})}, deliveryFiles)
export default defineStation({...base, ${coordinatorCapabilitySection}})
`)
  return entry
}
const worker= (world:World,displayName:string)=>expectOk(world,"sessions.spawn",{stationId:"coordinator",displayName,conversation:{}})
const drive=async(world:World,id:string,tag:string,steps:Array<{name:string;input?:Record<string,unknown>}>)=>{
  await expectOk(world,"sessions.prompt",{id,message:JSON.stringify({tag,steps}),delivery: "queue", recall:null})
  return until(tag,async()=>{
    let lines:string
    try {lines=await readFile(join(world.home,"worker-observations.jsonl"),"utf8")}catch{return undefined}
    const found=lines.split("\n").filter(Boolean).map(line=>JSON.parse(line)).filter(row=>row.id===id&&row.value.tag===tag)
    return found.length===steps.length?found.map(row=>row.value):undefined
  })
}

test("a dependent worker is admitted only after a different reviewer accepts the exact submission",async()=>{
  const world=await openWorld()
  await installCoordinator(world,[...units,{id:"WF-05.1",brief:"Next work in released paths",dependsOn:[],paths:["backend"],evidenceRequirements:["Focused check"]}])
  await world.host.tick()
  const implementer=await worker(world,"Implementer"),reviewer=await worker(world,"Reviewer"),dependent=await worker(world,"Dependent")
  const [unrelated]=await drive(world,implementer.id,"unrelated",[{name:"actions.coordinator.inspectWork"}])
  expect(unrelated.status).not.toBe(200)
  const [blocked]=await drive(world,dependent.id,"blocked",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.2"}}])
  expect(blocked.status).not.toBe(200)
  const [claimed,submitted,selfReview]=await drive(world,implementer.id,"implementation",[
    {name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.1"}},
    {name:"actions.coordinator.submitWork",input:{unitId:"WF-01.1",submissionId:"first",summary:"Ready for review",changedPaths:["backend/worker.ts"],evidence:["bun test worker.test.ts: passed"]}},
    {name:"actions.coordinator.claimReview",input:{unitId:"WF-01.1",submissionId:"first"}},
  ])
  expect(claimed.status).toBe(200)
  expect(claimed.body.claim.sessionId).toBe(implementer.id)
  expect(submitted.status).toBe(200)
  expect(selfReview.status).not.toBe(200)
  const [stillBlocked]=await drive(world,dependent.id,"still-blocked",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.2"}}])
  expect(stillBlocked.status).not.toBe(200)
  const [reviewClaim,accepted]=await drive(world,reviewer.id,"review",[
    {name:"actions.coordinator.claimReview",input:{unitId:"WF-01.1",submissionId:"first"}},
    {name:"actions.coordinator.reviewWork",input:{unitId:"WF-01.1",submissionId:"first",decision:"accept",summary:"Checked the fixture evidence",evidence:["Independent fixture check"]}},
  ])
  expect(reviewClaim.status).toBe(200)
  expect(accepted.status).toBe(200)
  const [admitted]=await drive(world,dependent.id,"admitted",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.2"}}])
  expect(admitted.status).toBe(200)
  expect(admitted.body.claim.sessionId).toBe(dependent.id)
  const [released]=await drive(world,reviewer.id,"released-paths",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-05.1"}}])
  expect(released.status).toBe(200)
},45_000)

const submit = (unitId:string,submissionId:string) => ({unitId,submissionId,summary:`Evidence for ${submissionId}`,changedPaths:["backend/worker.ts"],evidence:[`Claimed check for ${submissionId}`]})
const accept = (unitId:string,submissionId:string) => ({unitId,submissionId,decision:"accept",summary:`Reviewed ${submissionId}`,evidence:[`Independent claim for ${submissionId}`]})

test("exclusive paths and canonical claim identity survive restart and incompatible source edits",async()=>{
  const world=await openWorld()
  const definitions=[...units,
    {id:"WF-05.1",brief:"Conflicting backend work",dependsOn:[],paths:["backend/worker.ts"],evidenceRequirements:["Independent evidence"]},
    {id:"WC-02.1",brief:"Disjoint work",dependsOn:[],paths:["docs"],evidenceRequirements:["Independent evidence"]},
  ]
  const entry=await installCoordinator(world,definitions)
  await world.host.tick()
  const first=await worker(world,"First"),second=await worker(world,"Second")
  const [claim]=await drive(world,first.id,"first-claim",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.1"}}])
  expect(claim.status).toBe(200)
  const [conflict,disjoint,impersonatedSubmit]=await drive(world,second.id,"scope-check",[
    {name:"actions.coordinator.claimUnit",input:{unitId:"WF-05.1"}},
    {name:"actions.coordinator.claimUnit",input:{unitId:"WC-02.1"}},
    {name:"actions.coordinator.submitWork",input:submit("WF-01.1","wrong-worker")},
  ])
  expect(conflict.status).not.toBe(200)
  expect(disjoint.status).toBe(200)
  expect(impersonatedSubmit.status).not.toBe(200)
  expect((await rpc(world,"actions.coordinator.claimUnit",{unitId:"WF-05.1"})).status).not.toBe(200)
  await world.restart()
  await expectOk(world,"sessions.revive",{id:first.id})
  const [recovered]=await drive(world,first.id,"recover-claim",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.1"}}])
  expect(recovered.body).toEqual(claim.body)
  const changed=definitions.map(unit=>unit.id==="WF-01.1"?{...unit,brief:"Changed canonical unit scope",paths:["different"]}:unit)
  await writeFile(entry,(await readFile(entry,"utf8")).replace(JSON.stringify(definitions),JSON.stringify(changed)))
  await world.host.tick()
  const version=world.writer.current().stations.find(station=>station.id==="coordinator")!.pendingVersion!.fingerprint
  await expectOk(world,"host.reload",{stationId:"coordinator",expectedFingerprint:version})
  const [refused]=await drive(world,first.id,"changed-definition",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.1"}}])
  expect(refused.status).not.toBe(200)
  expect(JSON.stringify(refused.body)).toContain("reconciliation")
  const inspection=await expectOk(world,"actions.coordinator.inspectWork")
  expect(inspection.units.find((unit:any)=>unit.definition.id==="WF-01.1")).toMatchObject({definitionChanged:true,record:{unitId:"WF-01.1",claim:{sessionId:first.id,fingerprint:claim.body.claim.fingerprint,definition:{paths:["backend"]}}}})
  expect(inspection.units.find((unit:any)=>unit.definition.id==="WF-05.1").conflictingUnits).toEqual(["WF-01.1"])
},45_000)

test("a stale review racing a newer submission cannot accept it or unblock dependencies",async()=>{
  const world=await openWorld()
  const entry=await installCoordinator(world)
  const entered=join(world.root,"new-submission-entered"),release=join(world.root,"new-submission-release"),reviewEntered=join(world.root,"review-entered")
  const original=(await readFile(entry,"utf8")).replace(/\nexport default defineStation\([\s\S]*$/,"").replace(/, deliveryFiles\)\s*$/,", files)\n")
  await writeFile(entry,`import {writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
const files={read:deliveryFiles.read,replace:async(path,contents)=>{
  if(path.endsWith('/coordinator.json') && JSON.parse(contents).units.some(unit=>unit.submissions.at(-1)?.submissionId==='new') && !existsSync(${JSON.stringify(entered)})) {
    await writeFile(${JSON.stringify(entered)},'entered')
    while(!existsSync(${JSON.stringify(release)})) {
      await new Promise(resolve=>setTimeout(resolve,10))
    }
  }
  await deliveryFiles.replace(path,contents)
}}
${original}
export default defineStation({...base, ${coordinatorCapabilitySection}, actions:{...base.actions,reviewWork:{...base.actions.reviewWork,run:async(tend,input,ctx)=>{
  await writeFile(${JSON.stringify(reviewEntered)},'entered')
  return base.actions.reviewWork.run(tend,input,ctx)
}}}})
`)
  await world.host.tick()
  const implementer=await worker(world,"Implementer"),reviewer=await worker(world,"Reviewer"),dependent=await worker(world,"Dependent")
  await drive(world,implementer.id,"first",[
    {name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.1"}},
    {name:"actions.coordinator.submitWork",input:submit("WF-01.1","old")},
  ])
  await drive(world,reviewer.id,"old-review-claim",[{name:"actions.coordinator.claimReview",input:{unitId:"WF-01.1",submissionId:"old"}}])
  const newSubmission=drive(world,implementer.id,"new-submit",[{name:"actions.coordinator.submitWork",input:submit("WF-01.1","new")}])
  const exists=async(path:string)=>{try{await readFile(path);return true}catch{return undefined}}
  await until("new submission waiting on filesystem",()=>exists(entered))
  const staleReview=drive(world,reviewer.id,"stale-review",[{name:"actions.coordinator.reviewWork",input:accept("WF-01.1","old")}])
  try {await until("review invoked while submission is held",()=>exists(reviewEntered))}
  finally {await writeFile(release,"release")}
  const [[submitted],[refused]]=await Promise.all([newSubmission,staleReview])
  expect(submitted.status).toBe(200)
  expect(refused.status).not.toBe(200)
  expect(JSON.stringify(refused.body)).toContain("stale")
  const [blocked]=await drive(world,dependent.id,"blocked-after-race",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.2"}}])
  expect(blocked.status).not.toBe(200)
  const record=(await expectOk(world,"actions.coordinator.inspectWork")).units[0].record
  expect(record.status).toBe("submitted")
  expect(record.reviews).toEqual([])
  expect(record.submissions.map((submission:any)=>submission.submissionId)).toEqual(["old","new"])
  const [newClaim,changes]=await drive(world,reviewer.id,"new-review",[
    {name:"actions.coordinator.claimReview",input:{unitId:"WF-01.1",submissionId:"new"}},
    {name:"actions.coordinator.reviewWork",input:{...accept("WF-01.1","new"),decision:"changes"}},
  ])
  expect([newClaim.status,changes.status]).toEqual([200,200])
  const [corrected]=await drive(world,implementer.id,"corrected",[{name:"actions.coordinator.submitWork",input:submit("WF-01.1","corrected")}])
  expect(corrected.status).toBe(200)
  const [assigned,accepted]=await drive(world,reviewer.id,"corrected-review",[
    {name:"actions.coordinator.claimReview",input:{unitId:"WF-01.1",submissionId:"corrected"}},
    {name:"actions.coordinator.reviewWork",input:accept("WF-01.1","corrected")},
  ])
  expect([assigned.status,accepted.status]).toEqual([200,200])
  const [admitted]=await drive(world,dependent.id,"admitted-after-correction",[{name:"actions.coordinator.claimUnit",input:{unitId:"WF-01.2"}}])
  expect(admitted.status).toBe(200)
},45_000)
