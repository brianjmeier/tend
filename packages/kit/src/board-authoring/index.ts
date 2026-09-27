/**
 * Board authoring (ST-08) — the half of `tend/kit` a station's own code may
 * import as well as its view: pure over the board's shapes, no React, no
 * daemon state. The daemon serves exactly these names under `tend/kit` to a
 * station's controller (`apps/daemon/src/contexts/context-build.ts`); the
 * view gets them with the rest of the kit.
 */
export {
  boardActions,
  mermaidRoute,
  readDestination,
} from "./board-actions"
export {
  placeBeside,
  relativePlacement,
  type PlacementSide,
  type RelativePlacementInput,
} from "./relative-placement"
export {
  mermaidFlowchart,
  type FlowchartInput,
} from "./mermaid-flowchart"
export {
  mermaidEr,
  readEr,
  type ErEntity,
  type ErGraph,
  type ErInput,
  type ErRead,
  type ErRelationship,
} from "./mermaid-er"
export {
  erSource,
  reviseEr,
  type ErRevisionSummary,
} from "./mermaid-er-revision"
export {
  mermaidClass,
  classRelationKey,
} from "./mermaid-class"
export {
  readClassDiagram,
  isClassMember,
  type ClassNode,
  type ClassRelation,
  type ClassGraph,
  type ClassRead,
} from "./mermaid-class-reader"
export {
  classSource,
  reviseClass,
  type ClassRevisionSummary,
} from "./mermaid-class-revision"
export {
  flowchartSource,
  reviseFlowchart,
  type RevisionInput,
  type RevisionSummary,
} from "./flowchart-revision"
