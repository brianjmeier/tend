import { testClock } from "../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { local, type ActionProps, type Tend } from "tend"
import { pi } from "tend/agents"
import { conversationTestKit, agentCaller } from "tend/testing"
import { acceptanceTerminal } from "../../../tests/acceptance/terminal"
import { coordinatorStation } from "./station"
import guidance from "./guidance"
import { deliveryFiles, type DeliveryFiles } from "./lib/delivery/state"

const units=[
  {id:"WF-01.1",brief:"Parent path work",dependsOn:[],paths:["backend"],evidenceRequirements:["Focused check"]},
  {id:"WF-05.1",brief:"Child path work",dependsOn:[],paths:["backend/worker.ts"],evidenceRequirements:["Focused check"]},
  {id:"WC-02.1",brief:"Distinct prefix work",dependsOn:[],paths:["backend2"],evidenceRequirements:["Focused check"]},
]
const fixture=async(files:DeliveryFiles=deliveryFiles)=>{
  let nextId = 0
  const root=await mkdtemp(join(tmpdir(),"tend-coordinator-unit-"))
  const kit=conversationTestKit()
  const station=coordinatorStation({newId: () => `child-${++nextId}`, clock: { now: () => 0, ...testClock({ startsAt: 0 }).timers }, id:"coordinator",stateDirectory:root,units,machine:local({terminal:acceptanceTerminal({home:root}),agent:pi()})},files)
  const tend={sessions:{...kit.sessions,transcript:async({id}:{id:string})=>kit.get(id).glance}} as unknown as Tend
  const invoke=async(name:string,input:unknown={},sessionId?:string)=>{
    const ctx:ActionProps={ machine: "local",id:"coordinator",title:"Coordinator",sessions:kit.props(), requests: [], asked: [], fallback: null, signal: new AbortController().signal,caller:sessionId?agentCaller(sessionId):{kind:"user"}, checked: null, agentChoice: { kind: "available", choice: { program: station.machine.agent!.id }, preview: { program: { id: station.machine.agent!.id, label: station.machine.agent!.label ?? station.machine.agent!.id }, model: { kind: "unknown" }, effort: { kind: "unknown" } } } }
    return station.actions![name]!.run(tend,input as never,ctx)
  }
  const worker=()=>kit.sessions.spawn({displayName:"Existing worker",conversation:{keepAlive:false}})
  return {root,kit,invoke,worker}
}

test("concurrent overlapping claims admit only one worker and preserve disjoint prefix paths",async()=>{
  const f=await fixture()
  try {
    const a=await f.worker(),b=await f.worker()
    const answers=await Promise.allSettled([
      f.invoke("claimUnit",{unitId:"WF-01.1"},a.id),
      f.invoke("claimUnit",{unitId:"WF-05.1"},b.id),
    ])
    expect(answers.filter(answer=>answer.status==="fulfilled")).toHaveLength(1)
    expect(answers.filter(answer=>answer.status==="rejected")).toHaveLength(1)
    const independent=await f.invoke("claimUnit",{unitId:"WC-02.1"},b.id)
    expect(independent).toMatchObject({claim:{sessionId:b.id,definition:{paths:["backend2"]}}})
    const inspection=await f.invoke("inspectWork") as any
    expect(inspection.units.filter((unit:any)=>unit.record)).toHaveLength(2)
  } finally {await rm(f.root,{recursive:true,force:true})}
})

test("Pause during claim persistence keeps the saved identity and reports changed admission",async()=>{
  let release!:()=>void,entered!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve}),inside=new Promise<void>(resolve=>{entered=resolve})
  let held=false,pending:Promise<unknown>|undefined
  const files:DeliveryFiles={read:deliveryFiles.read,replace:async(path,contents)=>{
    if (!held&&path.endsWith("/coordinator.json")) {held=true;entered();await gate}
    await deliveryFiles.replace(path,contents)
  }}
  const f=await fixture(files)
  try {
    const worker=await f.worker()
    pending=f.invoke("claimUnit",{unitId:"WF-01.1"},worker.id);void pending.catch(()=>{})
    await inside
    await f.invoke("pause")
    release()
    await expect(pending).rejects.toThrow("decision was saved")
    const paused=await f.invoke("inspectWork") as any
    expect(paused.admission.mode).toBe("paused")
    expect(paused.units[0].record).toMatchObject({claim:{sessionId:worker.id},status:"claimed"})
    await expect(f.invoke("claimUnit",{unitId:"WF-01.1"},worker.id)).rejects.toThrow("paused")
    await f.invoke("resume")
    expect(await f.invoke("claimUnit",{unitId:"WF-01.1"},worker.id)).toMatchObject({claim:{sessionId:worker.id}})
    expect(f.kit.conversations).toHaveLength(1)
    expect(f.kit.get(worker.id).prompts).toEqual([])
  } finally {release();await pending?.catch(()=>{});await rm(f.root,{recursive:true,force:true})}
})

test("submission scope and submission ID prevent evidence replacement",async()=>{
  const f=await fixture()
  try {
    const worker=await f.worker()
    await f.invoke("claimUnit",{unitId:"WF-01.1"},worker.id)
    const input={unitId:"WF-01.1",submissionId:"one",summary:"Claimed evidence",changedPaths:["backend/worker.ts"],evidence:["check result"]}
    await expect(f.invoke("submitWork",{...input,changedPaths:["backend/../outside.ts"]},worker.id)).rejects.toThrow("relative paths")
    await expect(f.invoke("submitWork",{...input,changedPaths:["backend2/worker.ts"]},worker.id)).rejects.toThrow("captured scope")
    const submitted=await f.invoke("submitWork",input,worker.id)
    expect(await f.invoke("submitWork",input,worker.id)).toEqual(submitted)
    await expect(f.invoke("submitWork",{...input,evidence:["different result"]},worker.id)).rejects.toThrow("different evidence")
    const inspection=await f.invoke("inspectWork") as any
    expect(inspection.units[0].record.status).toBe("submitted")
    expect(inspection.units[0].record.submissions).toHaveLength(1)
  } finally {await rm(f.root,{recursive:true,force:true})}
})


test("authored guidance uses the existing public source selection and prepared launch paths",()=>{
  const program=pi({guidance:{source:guidance}})
  expect(program.skills?.["delivery-coordination"]).toBe(guidance)
  const command=program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir:"/owned-session",files:Object.fromEntries(Object.keys(program.files??{}).map((name)=>[name,`/owned-session/${name}`])),skills:{root:"/owned-session/tend-skills",names:Object.keys(program.skills!)}})
  expect(command.args).toContain("/owned-session/tend-skills/skills/delivery-coordination")
  expect(command.args).toContain("/owned-session/tend-skills/skills/tend")
})
