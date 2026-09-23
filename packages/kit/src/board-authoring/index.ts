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
  flowchartSource,
  reviseFlowchart,
  type RevisionInput,
  type RevisionSummary,
} from "./flowchart-revision"
