export type UnitDefinition = {
  id: string
  brief: string
  dependsOn: string[]
  paths: string[]
  evidenceRequirements: string[]
}
export type WorkSubmission = {
  submissionId: string
  summary: string
  changedPaths: string[]
  /** Authored claims/references, not proof that Tend executed these checks. */
  evidence: string[]
}
export type ReviewDecision = {
  submissionId: string
  sessionId: string
  decision: "accept" | "changes"
  summary: string
  evidence: string[]
}
export type UnitRecord = {
  unitId: string
  claim: {sessionId: string; stationId: string; definition: UnitDefinition; fingerprint: string}
  status: "claimed" | "submitted" | "changes_requested" | "accepted"
  submissions: WorkSubmission[]
  reviewClaims: Array<{submissionId: string; sessionId: string}>
  reviews: ReviewDecision[]
}
export type CoordinatorState = { units: UnitRecord[] }
