import { createHash } from "node:crypto"
import { join } from "node:path"
import { defineStation, type ActionProps, type Tend } from "tend"
import { deliveryStation, type DeliveryOptions } from "./lib/delivery/station"
import { deliveryControl, deliveryFiles, type DeliveryFiles } from "./lib/delivery/state"
import { coordinatorState } from "./state"
import type { CoordinatorState, ReviewDecision, UnitDefinition, UnitRecord, WorkSubmission } from "./types"

export type CoordinatorOptions = DeliveryOptions & {units:UnitDefinition[]}
const pathName = (value:string) => {
  const path=value.replace(/\/+$/, "")
  if (!path || path.startsWith("/") || /^[a-z]:/i.test(path) || /[\\*?]/.test(path) || path.split("/").some(part=>!part || part==="." || part==="..")) {
    throw new Error("Use exact relative paths or subtrees without traversal or glob patterns.")
  }
  return path
}
const unique = (values:string[]) => [...new Set(values)].sort()
const contains = (parent:string,child:string) => parent===child || child.startsWith(`${parent}/`)
const overlaps = (left:string[],right:string[]) => left.some(a=>right.some(b=>contains(a,b)||contains(b,a)))
const fingerprint = (definition:UnitDefinition) => createHash("sha256").update(JSON.stringify(definition)).digest("hex")
const same = (left:unknown,right:unknown) => JSON.stringify(left)===JSON.stringify(right)
const strings = {type:"array" as const,items:"string" as const}
const unitInput = {unitId:"string" as const}
const submissionInput = {...unitInput,submissionId:"string" as const}

/** Copy the whole directory; these policy records belong only to this example. */
export const coordinatorStation = (options:CoordinatorOptions,files:DeliveryFiles=deliveryFiles) => {
  const definitions=new Map<string,UnitDefinition>()
  for (const unit of options.units) {
    if (!unit.id.trim() || !unit.brief.trim() || definitions.has(unit.id) || unit.paths.length===0) throw new Error("Each unit needs a unique stable ID, brief and reserved paths.")
    definitions.set(unit.id,{id:unit.id,brief:unit.brief,dependsOn:unique(unit.dependsOn),paths:unique(unit.paths.map(pathName)),evidenceRequirements:[...unit.evidenceRequirements]})
  }
  for (const unit of definitions.values()) for (const dependency of unit.dependsOn) {
    if (!definitions.has(dependency) || dependency===unit.id) throw new Error(`Unit ${unit.id} has an invalid dependency ${dependency}.`)
  }
  const store=coordinatorState(join(options.stateDirectory,"coordinator.json"),files)
  const control=deliveryControl(join(options.stateDirectory,"control.json"),options.clock,files)
  const base=deliveryStation(options,files)
  const definitionFor = (id:string) => {
    const definition=definitions.get(id)
    if (!definition) throw new Error(`Unit ${id} is not currently declared.`)
    return definition
  }
  const recordFor = (state:CoordinatorState,id:string) => state.units.find(unit=>unit.unitId===id)
  const current = (record:UnitRecord) => {
    const definition=definitionFor(record.unitId)
    if (record.claim.fingerprint!==fingerprint(definition)) throw new Error(`Unit ${record.unitId} definition changed. Inspect the captured definition and perform explicit authored reconciliation; its canonical ID stays unchanged.`)
    return record
  }
  const unmet = (state:CoordinatorState,definition:UnitDefinition) => definition.dependsOn.filter(id=>{
    const dependency=recordFor(state,id)
    return dependency?.status!=="accepted" || dependency.claim.fingerprint!==fingerprint(definitionFor(id))
  })
  const conflicts = (state:CoordinatorState,definition:UnitDefinition) => state.units.filter(record=>record.unitId!==definition.id && record.status!=="accepted" && overlaps(definition.paths,record.claim.definition.paths)).map(record=>record.unitId)
  const existing = (state:CoordinatorState,id:string) => {
    const record=recordFor(state,id)
    if (!record) throw new Error(`Unit ${id} has no accepted claim.`)
    return current(record)
  }
  const latest = (record:UnitRecord,submissionId:string) => {
    if (record.submissions.at(-1)?.submissionId!==submissionId) throw new Error("This review is stale; only the current exact submission can be reviewed.")
  }
  const mutate = async <T>(tend:Tend,ctx:ActionProps,admission:boolean,operation:(state:CoordinatorState,sessionId:string)=>{value:T;changed:boolean}) => {
    if (ctx.caller.kind!=="agent") throw new Error("This action requires the authenticated worker or reviewer, not a supplied session identity.")
    const sessionId=ctx.caller.sessionId
    const permit=admission?await control.admit():undefined
    return store.exclusive(async(state,save)=>{
      await tend.sessions.transcript({id:sessionId})
      if (permit!==undefined) await control.ensure(permit)
      const result=operation(state,sessionId)
      if (!result.changed) return result.value
      await save()
      try {
        await tend.sessions.transcript({id:sessionId})
        if (permit!==undefined) await control.ensure(permit)
      } catch(error) {
        throw new Error(`The coordinator decision was saved before authority/admission changed; inspect its retained record: ${error instanceof Error?error.message:String(error)}`)
      }
      return result.value
    })
  }
  return defineStation({
    ...base,
    actions:{
      ...base.actions,
      inspectWork:{
        description:"Inspect authored scope, reservations, claimed evidence and review decisions; these are not automatic code-quality proof.",input:{},
        async run(_tend,_input,ctx) {
          const state=await store.observe(),admission=await control.read()
          return {stationId:ctx.id,sessions:ctx.sessions,admission,units:[...definitions.values()].map(definition=>{
            const record=recordFor(state,definition.id)??null
            const definitionChanged=record!==null&&record.claim.fingerprint!==fingerprint(definition)
            const unmetDependencies=unmet(state,definition),conflictingUnits=conflicts(state,definition)
            return {definition,fingerprint:fingerprint(definition),record,definitionChanged,unmetDependencies,conflictingUnits,
              available:admission.mode==="running"&&record===null&&unmetDependencies.length===0&&conflictingUnits.length===0}
          }),retainedUndeclared:state.units.filter(record=>!definitions.has(record.unitId))}
        },
      },
      claimUnit:{
        description:"Claim one dependency-ready unit for the authenticated worker and reserve its captured paths.",input:unitInput,
        run:(tend:Tend,input:{unitId:string},ctx:ActionProps)=>mutate(tend,ctx,true,(state,sessionId)=>{
          const definition=definitionFor(input.unitId),prior=recordFor(state,input.unitId)
          if (prior) {
            current(prior)
            if (prior.claim.sessionId!==sessionId) throw new Error("Another worker holds this unit's claim.")
            return {value:prior,changed:false}
          }
          if (unmet(state,definition).length) throw new Error("Required dependencies have not received an accepted review of their current definitions.")
          if (conflicts(state,definition).length) throw new Error("Another active unit reserves an overlapping path.")
          const record:UnitRecord={unitId:definition.id,claim:{sessionId,stationId:ctx.id,definition:structuredClone(definition),fingerprint:fingerprint(definition)},status:"claimed",submissions:[],reviewClaims:[],reviews:[]}
          state.units.push(record)
          return {value:record,changed:true}
        }),
      },
      submitWork:{
        description:"Record this worker's exact evidence submission; submission does not release paths or satisfy dependencies.",
        input:{...submissionInput,summary:"string",changedPaths:strings,evidence:strings},
        run:(tend:Tend,input:WorkSubmission & {unitId:string},ctx:ActionProps)=>mutate(tend,ctx,false,(state,sessionId)=>{
          const record=existing(state,input.unitId)
          if (record.claim.sessionId!==sessionId) throw new Error("Only the claimed worker can submit its work.")
          const submission:WorkSubmission={submissionId:input.submissionId,summary:input.summary,changedPaths:unique(input.changedPaths.map(pathName)),evidence:input.evidence}
          if (!submission.submissionId.trim() || !submission.summary.trim() || !submission.evidence.length) throw new Error("Submission needs an ID, summary and evidence claims/references.")
          if (submission.changedPaths.some(path=>!record.claim.definition.paths.some(parent=>contains(parent,path)))) throw new Error("Reported changed paths exceed this claim's captured scope.")
          const prior=record.submissions.find(item=>item.submissionId===submission.submissionId)
          if (prior) {
            if (!same(prior,submission)) throw new Error("This submission ID already identifies different evidence.")
            return {value:prior,changed:false}
          }
          if (record.status==="accepted") throw new Error("This unit already has an accepted review; changing it requires explicit authored reconciliation.")
          record.submissions.push(submission);record.status="submitted"
          return {value:submission,changed:true}
        }),
      },
      claimReview:{
        description:"A different authenticated session reserves review of the current exact submission.",input:submissionInput,
        run:(tend:Tend,input:{unitId:string;submissionId:string},ctx:ActionProps)=>mutate(tend,ctx,true,(state,sessionId)=>{
          const record=existing(state,input.unitId);latest(record,input.submissionId)
          if (record.claim.sessionId===sessionId) throw new Error("The implementer cannot claim its own independent review.")
          const prior=record.reviewClaims.find(item=>item.submissionId===input.submissionId)
          if (prior) {
            if (prior.sessionId!==sessionId) throw new Error("Another reviewer holds this submission.")
            return {value:prior,changed:false}
          }
          const claim={submissionId:input.submissionId,sessionId};record.reviewClaims.push(claim)
          return {value:claim,changed:true}
        }),
      },
      reviewWork:{
        description:"Record the assigned reviewer's decision on the current submission; identity separation is authored policy, not code-quality proof.",
        input:{...submissionInput,decision:{type:"string",enum:["accept","changes"]},summary:"string",evidence:strings},
        run:(tend:Tend,input:Omit<ReviewDecision,"sessionId"> & {unitId:string},ctx:ActionProps)=>mutate(tend,ctx,true,(state,sessionId)=>{
          const record=existing(state,input.unitId);latest(record,input.submissionId)
          if (record.claim.sessionId===sessionId || record.reviewClaims.find(item=>item.submissionId===input.submissionId)?.sessionId!==sessionId) throw new Error("Only this submission's distinct assigned reviewer may decide.")
          if (!input.summary.trim() || !input.evidence.length) throw new Error("Review needs a summary and evidence claims/references.")
          const decision:ReviewDecision={submissionId:input.submissionId,sessionId,decision:input.decision,summary:input.summary,evidence:input.evidence}
          const prior=record.reviews.find(item=>item.submissionId===input.submissionId)
          if (prior) {
            if (!same(prior,decision)) throw new Error("This submission already has a different review decision.")
            return {value:prior,changed:false}
          }
          if (unmet(state,record.claim.definition).length) throw new Error("The captured dependencies no longer have accepted reviews of their current definitions.")
          record.reviews.push(decision);record.status=decision.decision==="accept"?"accepted":"changes_requested"
          return {value:decision,changed:true}
        }),
      },
    },
  })
}
