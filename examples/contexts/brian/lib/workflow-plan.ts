// workflow-plan.ts — the words a workflow record reads as, pure and
// browser-safe: the view bundle imports these where `workflow-record.ts`
// reaches for node:fs. Types stay in the record module.
import type { EdgeVia, WorkflowEdge, WorkflowRecord } from "./workflow-record";

export const WORKFLOW_NAME = "workflow";

/** The record's name, else the one word every workflow answers to. */
export const workflowName = (record: Pick<WorkflowRecord, "name">): string => (record.name === undefined || record.name.trim().length === 0 ? WORKFLOW_NAME : record.name);

/** `moonshot/Kimi K3` → `Kimi K3`; `Kimi K3 US Modal (litellm)` → `Kimi K3 US Modal`: the route path and the provider suffix go, the name stays (the renderer's own spelling). */
export const shortModel = (model: string): string =>
	model
		.slice(model.lastIndexOf("/") + 1)
		.replace(/\s*\([^()]*\)\s*$/, "")
		.trim();

/** How an edge is crossed; an edge written before v4 reads as a plain move. */
export const edgeVia = (edge: Pick<WorkflowEdge, "via">): EdgeVia => edge.via ?? "move";

/* ————— the handoff, as words (v4 §1, R3.2, R3.3) ————— */

/** The section a target's prompt carries (R3.2): fenced so a verbatim body never reads as instructions; the artefact's description first. */
export const handoffSection = (handoff: { readonly name: string; readonly from: string; readonly description: string; readonly body: string }): string =>
	`<handoff name="${handoff.name}" from="${handoff.from}">\n${handoff.description}\n${handoff.body}\n</handoff>`;

/** `[handoff findings · research → review]` — a handed artefact's mail header (R3.11); `report` keeps `[workflow <node>]`. */
export const handoffHeader = (handoff: { readonly name: string; readonly from: string; readonly to: string }): string => `[handoff ${handoff.name} · ${handoff.from} → ${handoff.to}]`;

/** The refusals every carrying verb speaks, one sentence each. */
export const handoffSentences = {
	missing: (from: string, to: string, name: string): string => `edge ${from} → ${to} hands over "${name}"; pass handoff: { name: "${name}", text } (or paths for a file).`,
	undeclared: (from: string, to: string, given: string, declared: string | undefined): string =>
		`edge ${from} → ${to} declares no handoff "${given}"; ${declared === undefined ? "it hands over nothing — define the edge with a handoff first" : `it hands over "${declared}"`}.`,
	nobody: (to: string): string => `hand needs a standing session in ${to} — enter one or delegate into it first, or redefine the edge as spawn.`,
	shared: (name: string): string => `handoff "${name}" lands in the workspace, and a shared checkout is Brian's: delegate with an isolated workspace, or redefine the edge's inject as prompt or mail.`,
} as const;
