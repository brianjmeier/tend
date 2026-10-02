/**
 * Board authoring (ST-08) — the half of `tend/kit` a station's own code may
 * import as well as its view: pure over the board's shapes, no React, no
 * daemon state. The daemon serves exactly these names under `tend/kit` to a
 * station's controller (`apps/daemon/src/stations/station-build.ts`); the
 * view gets them with the rest of the kit.
 */
export {
  boardActions,
  mermaidRoute,
  readDestination,
  readWholeBoard,
} from "./board-actions"
export { planLegacyConversion, type LegacyConversionInput } from "./legacy-conversion"
export {
  placeBeside,
  relativePlacement,
  type PlacementSide,
  type RelativePlacementInput,
} from "./relative-placement"
export {
  boardTable,
  type TableCell,
  type TableInput,
} from "./board-table"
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
  mermaidState,
  readStateDiagram,
  stateDiagramPrefix,
  stateNodeId,
  stateTransitionId,
  type StateGraph,
  type StateInput,
  type StateKind,
  type StateNode,
  type StateTransition,
} from "./mermaid-state"
export {
  stateSource,
  reviseState,
  type StateRevisionInput,
  type StateRevisionSummary,
} from "./mermaid-state-revision"
export {
  mermaidMindmap,
  readMindmap,
  mindmapNodeKey,
  mindmapShapeId,
  type Mindmap,
  type MindmapInput,
  type MindmapNode,
} from "./mermaid-mindmap"
export {
  mindmapSource,
  reviseMindmap,
  type MindmapRevisionInput,
  type MindmapRevisionSummary,
} from "./mermaid-mindmap-revision"
export {
  flowchartSource,
  reviseFlowchart,
  type RevisionInput,
  type RevisionSummary,
} from "./flowchart-revision"
