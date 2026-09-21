// workflow-action-inputs.ts — what each workflow verb takes on the wire, and
// the same as TypeScript types: define's nodes and edges, lock's nothing,
// enter's node, promote's name and summary, landPromotion's ask.
import type { Artefact, EdgeHandoff, EdgeVia } from "./workflow-record";

const artefactInput = {
	type: "object" as const,
	properties: {
		name: { type: "string" as const, description: "The artefact's name, as edges and consumes refer to it." },
		kind: { type: "string" as const, enum: ["text", "file", "files"], description: "A text handed over inline, one file, or a set of files." },
		description: { type: "string" as const, description: "One line: what it is — the first line of the section the target reads." },
	},
} as const;
export const defineInput = {
	board: { type: "string" as const, description: "Your board holding the stage boxes." },
	name: { type: "string" as const, optional: true, description: "The workflow's name when the board sheet has none." },
	nodes: {
		type: "array" as const,
		description: "One entry per box, at most twelve. A box's label becomes the node's title; `prompt` is the stage's standing brief, never this task's specifics.",
		items: {
			type: "object" as const,
			properties: {
				id: { type: "string" as const, description: "1–24 lowercase letters, digits and hyphens, unique in this workflow." },
				shape: { type: "string" as const, description: "The box's id on the board." },
				prompt: { type: "string" as const, description: "What any session does in this node, written so it still reads right promoted." },
				model: { type: "string" as const, optional: true, description: "An exact provider/model id from `models`." },
				thinkingLevel: { type: "string" as const, optional: true, description: "The node's effort." },
				actions: { type: "string" as const, optional: true, description: "A TypeScript module exporting default { name: { description, input, run } } — only when the node needs a tool of its own." },
				produces: { type: "array" as const, optional: true, description: "The artefacts a session here hands on.", items: artefactInput },
				consumes: { type: "array" as const, optional: true, description: "Names a sibling hands over on an edge into this node; the task brief is not an artefact.", items: { type: "string" as const } },
			},
		},
	},
	edges: {
		type: "array" as const,
		optional: true,
		description: "What each arrow means: who traverses (move: the session moves on; spawn: a sub-worker is delegated into the target; send: a message reaches whoever stands there) and what flows. An arrow not listed is a plain move with no handoff. The arrow makes the edge; this annotates it.",
		items: {
			type: "object" as const,
			properties: {
				from: { type: "string" as const, description: "The node the arrow leaves." },
				to: { type: "string" as const, description: "The node it reaches." },
				via: { type: "string" as const, enum: ["move", "spawn", "send"] },
				handoff: {
					type: "object" as const,
					optional: true,
					description: "The artefact this edge carries: a name `from` produces and `to` consumes, and how it lands — in the target's prompt as a fenced section, as mail after the prompt, or as files in the target's checkout at `path`.",
					properties: {
						name: { type: "string" as const },
						inject: { type: "string" as const, enum: ["prompt", "mail", "workspace"] },
						path: { type: "string" as const, optional: true, description: "For workspace: where the files land, relative to the target's checkout." },
					},
				},
			},
		},
	},
} as const;
export const lockInput = {} as const;
export const enterInput = {
	node: { type: "string" as const, description: "The node to move into." },
	session: { type: "string" as const, optional: true, description: "A background sub-worker you delegated; omit to move yourself." },
} as const;
export const promoteInput = {
	node: { type: "string" as const, description: "The node that turned out generic." },
	name: { type: "string" as const, description: "The permanent context's name and id: lowercase letters, digits, hyphens." },
	summary: { type: "string" as const, description: "One sentence for the person: what the context does and why it should stay." },
	session: { type: "string" as const, optional: true, description: "The Worker whose node it is — only when the person presses Promote on the node's panel; a Worker names itself by calling." },
} as const;
export const landPromotionInput = {
	askId: { type: "string" as const, description: "The ask promote returned, once the person's answer reached you as mail." },
} as const;

export type DefineNodeInput = { id: string; shape: string; prompt: string; model?: string; thinkingLevel?: string; actions?: string; produces?: Artefact[]; consumes?: string[] };
export type DefineEdgeInput = { from: string; to: string; via: EdgeVia; handoff?: EdgeHandoff };
export type DefineInput = { board: string; name?: string; nodes: DefineNodeInput[]; edges?: DefineEdgeInput[] };
export type EnterInput = { node: string; session?: string };
export type PromoteInput = { node: string; name: string; summary: string; session?: string };
export type LandPromotionInput = { askId: string };
