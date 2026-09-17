// workflow-plan.ts — the words a workflow record reads as, pure and
// browser-safe: the view bundle imports these where `workflow-record.ts`
// reaches for node:fs. Types stay in the record module.
import type { EdgeVia, WorkflowEdge, WorkflowRecord } from "./workflow-record";

export const WORKFLOW_NAME = "workflow";

/** The record's name, else the one word every workflow answers to. */
export const workflowName = (record: Pick<WorkflowRecord, "name">): string => (record.name === undefined || record.name.trim().length === 0 ? WORKFLOW_NAME : record.name);

/** How an edge is crossed; an edge written before v4 reads as a plain move. */
export const edgeVia = (edge: Pick<WorkflowEdge, "via">): EdgeVia => edge.via ?? "move";
