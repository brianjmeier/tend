import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import {
	createDefaultTendWireClient,
	type TendArtifactCommand,
	type TendArtifactDocument,
	type TendManageSessionCommand,
	type TendWireClient,
	TendWireError,
} from "./wire-client";

interface JsonSchema {
	readonly type?: string;
	readonly description?: string;
	readonly properties?: Readonly<Record<string, JsonSchema>>;
	readonly required?: readonly string[];
	readonly additionalProperties?: boolean;
	readonly minimum?: number;
	readonly maximum?: number;
	readonly minLength?: number;
	readonly maxLength?: number;
	readonly pattern?: string;
	readonly const?: string | number;
	readonly oneOf?: readonly JsonSchema[];
	readonly anyOf?: readonly JsonSchema[];
	readonly items?: JsonSchema;
	// A context command's declared input can arrive as a reference into its own
	// definitions, so both travel with the schema this extension passes on.
	readonly $ref?: string;
	readonly $defs?: Readonly<Record<string, JsonSchema>>;
}

const sessionDisplayNamePattern =
	"^(?:[^\\s\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]|[^\\s\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029][^\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]*[^\\s\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029])$";

const agentStatusEncoder = new TextEncoder();
const isSessionAgentStatus = (value: unknown): value is string =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= 160 &&
	value.trim() === value &&
	agentStatusEncoder.encode(value).byteLength <= 512 &&
	!/[\u0000-\u001f\u007f\u0085\u2028\u2029]/.test(value);

const artifactIdentityPattern = "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$";
const componentTypePattern = "^[a-z][a-z0-9-]{0,63}$";
const artifactTitlePattern = sessionDisplayNamePattern;

const artifactDocumentSchema: JsonSchema = {
	type: "object",
	properties: {
		version: { const: 1 },
		rootComponentId: { type: "string", pattern: artifactIdentityPattern },
		components: {
			type: "array",
			items: {
				type: "object",
				properties: {
					id: { type: "string", pattern: artifactIdentityPattern },
					type: { type: "string", pattern: componentTypePattern },
					properties: { type: "object", additionalProperties: true },
					children: { type: "array", items: { type: "string", pattern: artifactIdentityPattern } },
				},
				required: ["id", "type"],
				additionalProperties: false,
			},
		},
		data: { type: "object", additionalProperties: true },
	},
	required: ["version", "rootComponentId", "components", "data"],
	additionalProperties: false,
};

// The reserved board is the one artifact whose id is literally "board" — the
// session's board surface (a UI convention, no daemon change).
const BOARD_ARTIFACT_ID = "board";
const BOARD_ARTIFACT_TITLE = "Board";
// What an author may write: the daemon decodes a document of at most 512
// components *including* the root stack this compiler wraps every list in, so
// the authored budget is one less. The core copy derives this from the decoder's
// own bound; a profile is a self-contained file that cannot import from `src/`,
// so it carries the number and `board-parity.test.ts` is what keeps the two
// honest — it compiles a full list through both copies and decodes the result.
const MAX_BOARD_COMPONENTS = 511;
const MAX_BOARD_CONFLICT_RETRIES = 3;
const MAX_REPORTED_PROBLEMS = 12;

// The fixed vocabulary a board author may use: the step-1 hand-voice types,
// layout composition, and the existing print components. `type` is a closed
// enum here (no workflow-named component may ever join it, per the anti-coupling
// rule); the daemon stays an open document store, so this gate lives in the sugar.
//
// Properties are validated too, not just the type: a board that would render as
// a dashed "could not be rendered" box is rejected here, where the agent can
// still fix it, with a message naming the component, the problem, and the fix.
// Structurally identical to src/board.ts — that copy governs contexts, this one
// ships inside the profile.

// The types that render their children. Everything else is a leaf: the renderer
// ignores children there, so accepting them would silently drop authored work.
const boardContainerTypes = new Set<string>([
	"stack",
	"row",
	"group",
	"prose",
	"markdown",
	"callout",
]);

const isString = (value: unknown): boolean => typeof value === "string";

const isScalar = (value: unknown): boolean =>
	typeof value === "string" || typeof value === "number" || typeof value === "boolean";

const isStringList = (value: unknown): boolean =>
	Array.isArray(value) && value.every((entry) => typeof entry === "string");

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isActionIdentity = (value: unknown): boolean =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= 64 &&
	/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);

// Mirrors the renderer's `bindingFor`: a binding names a key in the surface's
// shared data, so it must be a plain, trimmed, non-poisoning string.
const isBinding = (value: unknown): boolean =>
	typeof value === "string" &&
	value.length > 0 &&
	value.length <= 128 &&
	value.trim() === value &&
	value !== "__proto__";

const planItemStates = ["open", "done", "crossed"];
const planItemKeys = new Set(["text", "state", "why", "actionId"]);

const isPlanItems = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length > 0 &&
	value.length <= 64 &&
	value.every(
		(item) =>
			isRecord(item) &&
			typeof item.text === "string" &&
			typeof item.state === "string" &&
			planItemStates.includes(item.state) &&
			(item.why === undefined || typeof item.why === "string") &&
			(item.actionId === undefined || isActionIdentity(item.actionId)) &&
			Object.keys(item).every((key) => planItemKeys.has(key)),
	);

const isAskActions = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length <= 4 &&
	value.every(
		(action) => isRecord(action) && typeof action.label === "string" && isActionIdentity(action.id),
	);

const isChartItems = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length > 0 &&
	value.every(
		(item) =>
			isRecord(item) &&
			typeof item.label === "string" &&
			typeof item.value === "number" &&
			Number.isFinite(item.value),
	);

const isTableRows = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.every((row) => Array.isArray(row) && row.every((cell) => isScalar(cell)));

interface PropertyRule {
	readonly required: boolean;
	readonly describe: string;
	readonly ok: (value: unknown) => boolean;
}

const rule = (
	required: boolean,
	describe: string,
	ok: (value: unknown) => boolean,
): PropertyRule => ({ required, describe, ok });

const text = (required: boolean): PropertyRule => rule(required, "a string", isString);

const oneOf = (required: boolean, values: readonly string[]): PropertyRule =>
	rule(
		required,
		`one of ${values.join(" | ")}`,
		(value) => typeof value === "string" && values.includes(value),
	);

interface ComponentRule {
	readonly properties: Readonly<Record<string, PropertyRule>>;
	// Near-miss property names an author is likely to reach for, mapped to what
	// the renderer actually reads. This is how `prompt` → `question` and
	// `bind` → `binding` become a correctable error instead of a blank box.
	readonly aliases?: Readonly<Record<string, string>>;
	readonly also?: (properties: Readonly<Record<string, unknown>>) => string | undefined;
}

const bindingRules = {
	label: text(true),
	binding: rule(true, "a plain data key", isBinding),
};

const bindingAliases = {
	bind: "binding",
	key: "binding",
	field: "binding",
	name: "binding",
	id: "binding",
	title: "label",
	text: "label",
};

const boardComponentRules: Readonly<Record<string, ComponentRule>> = {
	// hand-voice board vocabulary
	note: {
		properties: {
			text: text(true),
			size: oneOf(false, ["small", "regular", "large"]),
			tint: oneOf(false, ["ink", "green", "brick"]),
		},
		aliases: { body: "text", content: "text", note: "text", color: "tint" },
	},
	plan: {
		properties: {
			title: text(false),
			items: rule(
				true,
				"1–64 items of { text, state: open | done | crossed, why?, actionId? }",
				isPlanItems,
			),
		},
		aliases: { steps: "items", tasks: "items", entries: "items", heading: "title" },
	},
	pin: {
		properties: { text: text(true), title: text(false) },
		aliases: { body: "text", content: "text", code: "text", label: "title" },
	},
	sketch: {
		properties: {
			idiom: oneOf(true, ["boxes-arrows", "ring", "underline", "margin-arrow"]),
			labels: rule(false, "a list of strings", isStringList),
		},
		aliases: { kind: "idiom", style: "idiom", shape: "idiom", label: "labels" },
	},
	ask: {
		properties: {
			question: text(true),
			actions: rule(false, "at most 4 items of { id, label }", isAskActions),
		},
		aliases: {
			prompt: "question",
			text: "question",
			title: "question",
			body: "question",
			label: "question",
			buttons: "actions",
			choices: "actions",
			options: "actions",
		},
	},
	"session-ref": {
		properties: { sessionId: text(true), label: text(false), note: text(false) },
		aliases: { session: "sessionId", id: "sessionId", title: "label" },
	},
	"context-ref": {
		properties: { contextId: text(true), label: text(false), note: text(false) },
		aliases: { context: "contextId", id: "contextId", title: "label" },
	},
	group: {
		properties: {
			title: text(false),
			collapsed: rule(false, "a boolean", (value) => typeof value === "boolean"),
		},
		aliases: { heading: "title", label: "title", name: "title" },
	},
	// layout composition
	stack: { properties: {} },
	row: { properties: {} },
	// existing print components
	heading: {
		properties: {
			text: text(true),
			level: rule(
				false,
				"an integer from 1 through 4",
				(value) =>
					typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 4,
			),
		},
		aliases: { title: "text", label: "text" },
	},
	prose: {
		properties: { text: text(true) },
		aliases: { body: "text", content: "text", markdown: "text" },
	},
	markdown: {
		properties: { text: text(true) },
		aliases: { body: "text", content: "text", markdown: "text" },
	},
	callout: {
		properties: {
			title: text(false),
			text: text(false),
			tone: oneOf(false, ["neutral", "positive", "warning", "critical"]),
		},
		aliases: { body: "text", content: "text", heading: "title" },
		also: (properties) =>
			properties.title === undefined && properties.text === undefined
				? "needs `title`, `text`, or both"
				: undefined,
	},
	code: {
		properties: { code: text(true), language: text(false) },
		aliases: { text: "code", source: "code", body: "code", lang: "language" },
	},
	table: {
		properties: {
			columns: rule(true, "a list of column names", isStringList),
			rows: rule(true, "a list of rows, each a list of scalars", isTableRows),
		},
		aliases: { headers: "columns", header: "columns", data: "rows" },
		also: (properties) => {
			const columns = properties.columns;
			const rows = properties.rows;
			return Array.isArray(columns) &&
				Array.isArray(rows) &&
				rows.some((row) => Array.isArray(row) && row.length !== columns.length)
				? `every row needs exactly ${columns.length} cells, one per column`
				: undefined;
		},
	},
	list: {
		properties: {
			items: rule(
				true,
				"a list of scalars",
				(value) => Array.isArray(value) && value.every((item) => isScalar(item)),
			),
		},
		aliases: { entries: "items", values: "items", rows: "items" },
	},
	metric: {
		properties: { label: text(true), value: rule(true, "a string, number, or boolean", isScalar) },
		aliases: { title: "label", name: "label" },
	},
	chart: {
		properties: {
			items: rule(true, "a non-empty list of { label, value: number }", isChartItems),
		},
		aliases: { data: "items", series: "items", values: "items", bars: "items" },
	},
	diagram: {
		properties: { nodes: rule(true, "a list of strings", isStringList), label: text(false) },
		aliases: { steps: "nodes", items: "nodes", boxes: "nodes" },
	},
	image: {
		properties: {
			source: rule(
				true,
				"a data:image/(png|jpeg|webp|gif);base64 URI",
				(value) =>
					typeof value === "string" &&
					/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value),
			),
			alt: text(true),
		},
		aliases: { src: "source", url: "source", data: "source", caption: "alt" },
	},
	divider: { properties: {} },
	"text-input": { properties: bindingRules, aliases: bindingAliases },
	// A `select` starts unselected wherever it is mounted — a board, a context's
	// region strip, the intake at a door. An answer nobody gave is not an answer,
	// so an author who wants one already in the box names it with `value`.
	select: {
		properties: {
			...bindingRules,
			// An option with no name would wear the same empty value as the
			// unselected state the renderer shows, so choosing "no answer yet" would
			// submit the author's option and nothing downstream could tell them
			// apart. An empty label names nothing anyway.
			options: rule(
				true,
				"a non-empty list of non-empty strings",
				(value) =>
					Array.isArray(value) &&
					value.length > 0 &&
					isStringList(value) &&
					value.every((option) => option !== ""),
			),
			value: rule(false, "a string", isString),
		},
		aliases: {
			...bindingAliases,
			choices: "options",
			values: "options",
			default: "value",
			selected: "value",
			preselect: "value",
		},
		also: (properties) => {
			const preselected = properties.value;
			const options = properties.options;
			return typeof preselected === "string" &&
				Array.isArray(options) &&
				!options.includes(preselected)
				? "`value` preselects an option, so it must be one of `options`"
				: undefined;
		},
	},
	checkbox: { properties: bindingRules, aliases: bindingAliases },
	button: {
		properties: {
			label: text(true),
			actionId: rule(
				true,
				"an action id the author handles ([A-Za-z0-9][A-Za-z0-9._-]*)",
				isActionIdentity,
			),
		},
		aliases: {
			action: "actionId",
			id: "actionId",
			onClick: "actionId",
			command: "actionId",
			text: "label",
			title: "label",
		},
	},
};

const boardComponentTypes = new Set<string>(Object.keys(boardComponentRules));

// The vocabulary, told to the agent up front. Prompt budget is real, so this is
// terse — but it is complete: every type, every required property (*), the
// children rule, and the two interaction rails. An agent that reads this should
// never need a second attempt.
const BOARD_UPDATE_DESCRIPTION =
	"Create or replace this session's board — the durable handwriting-and-references surface the user glances at. Pass the ordered semantic component list; Tend compiles the document, owns stable component ids, and retries on revision conflict. Invalid components are rejected whole (nothing is written) with a message naming the component, the problem, and the fix — read it and call again.";

const BOARD_COMPONENTS_DESCRIPTION = [
	"Ordered board components. Each is { type, properties?, children? }. * marks a required property; everything else listed is optional; unknown properties are an error.",
	"HAND: note{text*,size:small|regular|large,tint:ink|green|brick} plan{items*:[{text*,state*:open|done|crossed,why,actionId}],title} pin{text*,title} sketch{idiom*:boxes-arrows|ring|underline|margin-arrow,labels} ask{question*,actions:[{id*,label*}]} session-ref{sessionId*,label,note} context-ref{contextId*,label,note} group{title,collapsed}.",
	"PRINT: heading{text*,level:1-4} prose{text*} markdown{text*} callout{title,text,tone:neutral|positive|warning|critical — needs title or text} code{code*,language} table{columns*,rows*} list{items*} metric{label*,value*} chart{items*:[{label*,value*}]} diagram{nodes*,label} image{source*:data-URI,alt*} divider{}.",
	"INPUTS: text-input{label*,binding*} select{label*,binding*,options*,value — a select starts unselected unless `value` names one of its options} checkbox{label*,binding*} button{label*,actionId*}.",
	"LAYOUT is composition: stack{} and row{} nest via children. Only stack, row, group, prose, markdown, callout take children — every other type is a leaf and children on it are an error. A row's child may carry weight (positive number) for proportional width.",
	"ASK: inputs are SIBLINGS of the ask in the same list, never its children. Whichever button or ask action the user presses carries every bound value on the board, keyed by its binding.",
	"INTERACTIVE PLAN: give a plan item an actionId and the user can tick it themselves; the tick dispatches that actionId with data { item: the item's text, checked: true|false } plus the bound values. Items without actionId stay static authored state, and a crossed item is never checkable.",
].join(" ");

// `weight` is a row-child knob, so any component may carry it (board-api.md §1:
// author-driven structured knobs are fine, renderer templates are not).
const universalProperties: Readonly<Record<string, PropertyRule>> = {
	weight: rule(
		false,
		"a positive number (a row child's proportional width)",
		(value) => typeof value === "number" && Number.isFinite(value) && value > 0,
	),
};

function editDistance(a: string, b: string): number {
	const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
	for (let row = 1; row <= a.length; row += 1) {
		let diagonal = previous[0]!;
		previous[0] = row;
		for (let column = 1; column <= b.length; column += 1) {
			const candidate = Math.min(
				previous[column]! + 1,
				previous[column - 1]! + 1,
				diagonal + (a[row - 1] === b[column - 1] ? 0 : 1),
			);
			diagonal = previous[column]!;
			previous[column] = candidate;
		}
	}
	return previous[b.length]!;
}

// What the author probably meant by an unknown property: an explicit near-miss
// alias first, then a spelling neighbour.
function suggestProperty(componentRule: ComponentRule, key: string): string | undefined {
	const known = Object.keys(componentRule.properties);
	const alias = componentRule.aliases?.[key];
	if (alias !== undefined && known.includes(alias)) return alias;
	const lowered = key.toLowerCase();
	return known.find(
		(candidate) =>
			candidate.toLowerCase() === lowered ||
			(key.length >= 4 && editDistance(candidate.toLowerCase(), lowered) <= 2),
	);
}

// A board the agent can still fix: every problem found in one pass, each naming
// the component, what is wrong, and what to write instead.
export class BoardValidationError extends Error {
	readonly problems: readonly string[];
	constructor(problems: readonly string[]) {
		const shown = problems.slice(0, MAX_REPORTED_PROBLEMS);
		const remaining = problems.length - shown.length;
		super(
			[
				"Tend board rejected — nothing was written. Fix these and call again:",
				...shown.map((problem) => `- ${problem}`),
				...(remaining > 0 ? [`- (and ${remaining} more)`] : []),
			].join("\n"),
		);
		this.name = "BoardValidationError";
		this.problems = problems;
	}
}

function knownPropertyList(componentRule: ComponentRule): string {
	const names = Object.keys(componentRule.properties);
	return names.length === 0 ? "no properties" : names.map((name) => `\`${name}\``).join(", ");
}

function validateComponentProperties(
	type: string,
	properties: Readonly<Record<string, unknown>>,
	where: string,
	problems: string[],
): void {
	const componentRule = boardComponentRules[type]!;
	const allowed = { ...universalProperties, ...componentRule.properties };
	// Unknown keys first: a near-miss of a *missing required* property is
	// reported as that missing property, so the author gets one fix, not two.
	const suggestions = new Map<string, string>();
	const unknownKeys: string[] = [];
	for (const key of Object.keys(properties)) {
		if (key in allowed) continue;
		unknownKeys.push(key);
		const suggestion = suggestProperty(componentRule, key);
		if (suggestion !== undefined && !suggestions.has(suggestion)) {
			suggestions.set(suggestion, key);
		}
	}
	const folded = new Set<string>();
	for (const [name, propertyRule] of Object.entries(allowed)) {
		const value = properties[name];
		if (value === undefined) {
			if (!propertyRule.required) continue;
			const nearMiss = suggestions.get(name);
			if (nearMiss === undefined) {
				problems.push(
					`${where}: missing required property \`${name}\` (${propertyRule.describe}).`,
				);
			} else {
				folded.add(nearMiss);
				problems.push(
					`${where}: missing required property \`${name}\` (did you mean \`${name}\`? got \`${nearMiss}\`).`,
				);
			}
			continue;
		}
		if (!propertyRule.ok(value)) {
			problems.push(`${where}: property \`${name}\` must be ${propertyRule.describe}.`);
		}
	}
	for (const key of unknownKeys) {
		if (folded.has(key)) continue;
		const suggestion = suggestProperty(componentRule, key);
		problems.push(
			suggestion === undefined
				? `${where}: unknown property \`${key}\` — \`${type}\` takes ${knownPropertyList(componentRule)}.`
				: `${where}: unknown property \`${key}\` (did you mean \`${suggestion}\`?).`,
		);
	}
	const also = componentRule.also?.(properties);
	if (also !== undefined) problems.push(`${where}: ${also}.`);
}

interface BoardInputComponent {
	readonly type: string;
	readonly properties?: Readonly<Record<string, unknown>>;
	readonly children?: readonly BoardInputComponent[];
}

// Compile a semantic component list into an ArtifactDocument: a root `stack`
// wraps the top-level list and every component gets a stable id from its
// position path (`c0`, `c0-1`, …), so the same list always compiles identically.
// Layout is composition — nesting under row/stack/group is the only layout knob.
// Throws a BoardValidationError listing every fixable problem in the list, or a
// plain Error on an over-large one.
//
// `MAX_BOARD_COMPONENTS` bounds the authored components; the root stack this
// wraps them in is not one of them, which is why the guard reads `>=` against
// the length before the push rather than counting the root in — and why the
// budget is one under what the daemon's decoder accepts, since the decoder does
// count the root.
export function compileBoardDocument(
	components: readonly BoardInputComponent[],
): TendArtifactDocument {
	const compiled: TendArtifactDocument["components"][number][] = [];
	const problems: string[] = [];
	const walk = (node: BoardInputComponent, id: string, path: string): void => {
		if (typeof node !== "object" || node === null || Array.isArray(node)) {
			problems.push(`${path}: not a component — write { type, properties?, children? }.`);
			return;
		}
		if (compiled.length >= MAX_BOARD_COMPONENTS) {
			throw new Error(
				`A Tend component list carries at most ${MAX_BOARD_COMPONENTS} components.`,
			);
		}
		const where = `${String(node.type)} at ${path}`;
		const known = boardComponentTypes.has(node.type);
		if (!known) {
			problems.push(
				`${path}: unknown component type \`${String(node.type)}\` — Tend board types are ${[
					...boardComponentTypes,
				].join(", ")}.`,
			);
		} else if (node.properties !== undefined && !isRecord(node.properties)) {
			problems.push(`${where}: \`properties\` must be an object.`);
		} else {
			validateComponentProperties(node.type, node.properties ?? {}, where, problems);
		}
		const childIds: string[] = [];
		const children = node.children;
		if (children !== undefined) {
			if (!Array.isArray(children)) {
				problems.push(`${where}: \`children\` must be a list of components.`);
			} else {
				if (children.length > 0 && known && !boardContainerTypes.has(node.type)) {
					problems.push(
						node.type === "ask"
							? `${where}: an \`ask\` takes no children — it renders its \`actions\` only. Put the text-input/select/checkbox components beside the ask as siblings in the same list; their bound values ride along with the answer.`
							: `${where}: \`${node.type}\` takes no children — only ${[
									...boardContainerTypes,
								].join(", ")} nest children.`,
					);
				}
				children.forEach((child, index) => {
					const childId = `${id}-${index}`;
					childIds.push(childId);
					walk(child, childId, `${path}.children[${index}]`);
				});
			}
		}
		compiled.push({
			id,
			type: node.type,
			...(node.properties !== undefined && Object.keys(node.properties).length > 0
				? { properties: node.properties }
				: {}),
			...(childIds.length > 0 ? { children: childIds } : {}),
		});
	};
	const rootChildIds: string[] = [];
	components.forEach((node, index) => {
		const id = `c${index}`;
		rootChildIds.push(id);
		walk(node, id, `components[${index}]`);
	});
	if (problems.length > 0) throw new BoardValidationError(problems);
	return {
		version: 1,
		rootComponentId: "root",
		components: [{ id: "root", type: "stack", children: rootChildIds }, ...compiled],
		data: {},
	};
}

// The current revision of the active reserved board, if one exists.
function activeBoardRevision(inspected: unknown): number | undefined {
	if (!Array.isArray(inspected)) return undefined;
	for (const entry of inspected) {
		if (
			typeof entry === "object" &&
			entry !== null &&
			(entry as { artifactId?: unknown }).artifactId === BOARD_ARTIFACT_ID &&
			(entry as { lifecycle?: unknown }).lifecycle === "active" &&
			typeof (entry as { revision?: unknown }).revision === "number"
		) {
			return (entry as { revision: number }).revision;
		}
	}
	return undefined;
}

// Create-or-update the reserved board, owning the optimistic-revision retry
// loop: fetch the current revision, write, and on a create/update conflict
// refetch the revision and retry (at most three times).
export async function updateBoard(
	client: TendWireClient,
	components: readonly BoardInputComponent[],
	signal: AbortSignal | undefined,
): Promise<unknown> {
	const document = compileBoardDocument(components);
	let revision = activeBoardRevision(await client.inspectArtifacts(signal));
	for (let attempt = 0; ; attempt += 1) {
		try {
			const command: TendArtifactCommand =
				revision === undefined
					? {
							action: "create",
							artifactId: BOARD_ARTIFACT_ID,
							title: BOARD_ARTIFACT_TITLE,
							document,
						}
					: {
							action: "update",
							artifactId: BOARD_ARTIFACT_ID,
							expectedRevision: revision,
							title: BOARD_ARTIFACT_TITLE,
							document,
						};
			return await client.manageArtifact(command, signal);
		} catch (error) {
			const code = error instanceof TendWireError ? error.code : undefined;
			const isConflict =
				code === "artifact-revision-conflict" || code === "artifact-already-exists";
			if (!isConflict || attempt >= MAX_BOARD_CONFLICT_RETRIES) throw error;
			revision = activeBoardRevision(await client.inspectArtifacts(signal));
		}
	}
}

interface PiTextContent {
	readonly type: "text";
	readonly text: string;
}

interface PiToolResult {
	readonly content: readonly PiTextContent[];
	readonly details: unknown;
}

export interface PiToolDefinition {
	readonly name: string;
	readonly label: string;
	readonly description: string;
	readonly parameters: JsonSchema;
	readonly execute: (
		toolCallId: string,
		parameters: Record<string, unknown>,
		signal: AbortSignal | undefined,
	) => Promise<PiToolResult>;
}

export interface PiExtensionApi {
	registerTool(tool: PiToolDefinition): void;
	// Every tool configured for the session, the harness's own included. Optional
	// because not every harness can answer, and the answer is only used to avoid
	// taking a name that is already spoken for.
	getAllTools?(): readonly { readonly name: string }[];
	// Each event carries its own payload, so a handler written for one of them
	// cannot be handed to another. `E` is inferred from the event name at the
	// call, which is what makes `PiEventPayloads` binding rather than decorative.
	on<E extends PiEventName>(event: E, handler: PiEventHandler<E>): void;
}

interface PiThemeContext {
	readonly isIdle?: () => boolean;
	readonly ui: {
		getTheme(name: string): unknown | undefined;
		setTheme(theme: unknown): { readonly success: boolean; readonly error?: string };
		select?: (...args: unknown[]) => Promise<unknown>;
		confirm?: (...args: unknown[]) => Promise<unknown>;
		input?: (...args: unknown[]) => Promise<unknown>;
		editor?: (...args: unknown[]) => Promise<unknown>;
		custom?: (...args: unknown[]) => Promise<unknown>;
	};
}

// Pi's own field values, not invented ones: it sends `type: "session_start"` on
// every session start and `reason` is a closed set. Both are required now that
// this type describes only the event it is named for — while one handler shape
// served all four events, requiring them would have made the other three
// inexpressible, and the fix for that is never to hand a session-start event to
// an agent-start handler just because the compiler would allow it.
//
// Loose here is how the tests came to build events pi never sends, which is the
// same shape of mistake as the omitted `getAllTools`: a hand-written view of
// someone else's API is only ever as honest as the last person to check it.
interface PiSessionStartEvent {
	readonly type: "session_start";
	readonly reason: "startup" | "reload" | "new" | "resume" | "fork";
	readonly previousSessionFile?: string;
}

// Pi's other three lifecycle hooks. This extension reads nothing out of their
// payloads — it reapplies the theme and moves the activity base, both off the
// context — so the profile models them as carrying no field it will read.
//
// `never`-valued rather than `unknown`-valued, and the difference is the whole
// point: under `Record<string, unknown>` a session-start event is a legal
// argument here, so the quickest way to silence a required `type` is to stamp
// `{ type: "session_start" }` onto an agent-start call, which type-checks and
// lies. This shape refuses it. Whoever first needs a real field off one of
// these events has to read pi's types and say what it is — the compiler makes
// that a conversation instead of a shortcut.
type PiUnreadEvent = Readonly<Record<string, never>>;

interface PiEventPayloads {
	readonly session_start: PiSessionStartEvent;
	readonly session_shutdown: PiUnreadEvent;
	readonly agent_start: PiUnreadEvent;
	readonly agent_end: PiUnreadEvent;
}

export type PiEventName = keyof PiEventPayloads;

export type PiEventHandler<E extends PiEventName> = (
	event: PiEventPayloads[E],
	context: PiThemeContext,
) => void | Promise<void>;

export type PiSessionStartHandler = PiEventHandler<"session_start">;

export interface TendPiActivityRuntime {
	readonly startHeartbeat: (callback: () => void) => () => void;
	readonly timeoutSignal: () => AbortSignal;
}

export interface TendPiExtensionOptions {
	readonly activity?: TendPiActivityRuntime;
	readonly appearance?: TendPiAppearanceRuntime;
}

export type TendPiAppearance = "light" | "dark";

export interface TendPiAppearanceRuntime {
	readonly read: () => TendPiAppearance;
}

// The Tend app's settings.json lives in its *config* root. On macOS that is
// the same directory as its data root (~/Library/Application Support/…) — a
// coincidence of the platform, not a rule — while elsewhere config splits out
// to $XDG_CONFIG_HOME (default ~/.config). This runs inside pi, out of
// process, synchronously, at render time; no Tend seam can reach it, so the
// platform switch lives here.
const tendSettingsPath = (): string =>
	process.platform === "darwin"
		? join(
				homedir(),
				"Library",
				"Application Support",
				"dev.michiadas.tend",
				"settings.json",
			)
		: join(
				process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
				"dev.michiadas.tend",
				"settings.json",
			);

const defaultAppearanceRuntime: TendPiAppearanceRuntime = {
	read: () => {
		try {
			const value = JSON.parse(
				readFileSync(tendSettingsPath(), "utf8"),
			) as { readonly appearance?: unknown };
			return value.appearance === "dark" ? "dark" : "light";
		} catch {
			return "light";
		}
	},
};

const defaultActivityRuntime: TendPiActivityRuntime = {
	startHeartbeat: (callback) => {
		const timer = setInterval(callback, 5_000);
		timer.unref?.();
		return () => clearInterval(timer);
	},
	timeoutSignal: () => AbortSignal.timeout(1_500),
};

const activityOwner = Symbol.for("dev.michiadas.tend.pi-activity-owner");
const attentionMethods = ["select", "confirm", "input", "editor", "custom"] as const;

type Activity = "running" | "idle" | "requires-attention";
type AttentionMethod = (typeof attentionMethods)[number];
type AsyncUiMethod = (this: unknown, ...args: unknown[]) => Promise<unknown>;
type ActivityOwner = { readonly dispose: () => void };
type ActivityUi = PiThemeContext["ui"] & { [activityOwner]?: ActivityOwner };

function bindActivity(
	client: TendWireClient,
	context: PiThemeContext,
	runtime: TendPiActivityRuntime,
): {
	readonly setBase: (activity: "running" | "idle") => void;
	readonly dispose: () => void;
} {
	const ui = context.ui as ActivityUi;
	ui[activityOwner]?.dispose();
	let active = true;
	let baseActivity: "running" | "idle" = context.isIdle?.() === false ? "running" : "idle";
	let attentionDepth = 0;
	let inFlight = false;
	let pending = false;
	let lastEffective: Activity | undefined;

	const effectiveActivity = (): Activity =>
		attentionDepth > 0 ? "requires-attention" : baseActivity;
	const dispatch = (activity: Activity) => {
		if (!active) return;
		inFlight = true;
		void Promise.resolve()
			.then(() => client.reportActivity(activity, runtime.timeoutSignal()))
			.catch(() => undefined)
			.finally(() => {
				inFlight = false;
				if (!active || !pending) return;
				pending = false;
				dispatch(effectiveActivity());
			});
	};
	const report = (force = false) => {
		if (!active) return;
		const activity = effectiveActivity();
		if (!force && activity === lastEffective) return;
		lastEffective = activity;
		if (inFlight) {
			pending = true;
			return;
		}
		dispatch(activity);
	};

	const originals = new Map<AttentionMethod, AsyncUiMethod>();
	const wrappers = new Map<AttentionMethod, AsyncUiMethod>();
	for (const name of attentionMethods) {
		const original = ui[name] as AsyncUiMethod | undefined;
		if (original === undefined) continue;
		const wrapper: AsyncUiMethod = async function (...args) {
			attentionDepth += 1;
			report();
			try {
				return await Reflect.apply(original, this, args);
			} finally {
				attentionDepth = Math.max(0, attentionDepth - 1);
				report();
			}
		};
		originals.set(name, original);
		wrappers.set(name, wrapper);
		(ui as unknown as Record<AttentionMethod, AsyncUiMethod>)[name] = wrapper;
	}

	const stopHeartbeat = runtime.startHeartbeat(() => report(true));
	const owner: ActivityOwner = {
		dispose: () => {
			if (!active) return;
			active = false;
			pending = false;
			stopHeartbeat();
			for (const [name, original] of originals) {
				if (ui[name] === wrappers.get(name)) {
					(ui as unknown as Record<AttentionMethod, AsyncUiMethod>)[name] = original;
				}
			}
			if (ui[activityOwner] === owner) delete ui[activityOwner];
		},
	};
	ui[activityOwner] = owner;
	report(true);

	return {
		setBase: (activity) => {
			baseActivity = activity;
			report();
		},
		dispose: owner.dispose,
	};
}

function jsonResult(details: unknown): PiToolResult {
	return {
		content: [{ type: "text", text: JSON.stringify(details) }],
		details,
	};
}

// A context's own commands, registered as this session's tools (P1). The names
// are the context author's, never Tend's — so they have to survive being a tool
// name in a harness that never saw them before.
const isToolName = (value: unknown): value is string =>
	typeof value === "string" && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(value);

interface ContextCommandDescriptor {
	readonly id: string;
	readonly description: string;
	readonly inputSchema: JsonSchema;
}

// Whatever of the answer is usable, and nothing said about the rest: a daemon a
// version ahead should cost the tools it cannot describe, not the session. This
// is where a silently missing tool is most likely to have gone.
function readCommandDescriptors(value: unknown): readonly ContextCommandDescriptor[] {
	if (!Array.isArray(value)) return [];
	return value.filter(
		(entry): entry is ContextCommandDescriptor =>
			isRecord(entry) &&
			typeof entry.id === "string" &&
			typeof entry.description === "string" &&
			isRecord(entry.inputSchema),
	);
}

// The context id of the session this extension runs in. The extension is handed
// a capability, not an identity, so it asks: the inspection snapshot names the
// caller's own context. One session page of one is enough — nothing else here
// reads the listing.
async function readOwnContextId(
	client: TendWireClient,
	signal: AbortSignal | undefined,
): Promise<string | undefined> {
	const snapshot = await client.inspect({ contextLimit: 1, limit: 1 }, signal);
	if (!isRecord(snapshot) || !isRecord(snapshot.self)) return undefined;
	const contextId = snapshot.self.currentContextId;
	return typeof contextId === "string" && contextId.length > 0 ? contextId : undefined;
}

// A schema that cannot describe an object, whatever else it is: a declared
// non-object `type`, or a union whose every branch is itself one of those. A
// schema with no `type` at all — a `$ref` root, a union of structs, a bare
// `{ properties }` — is not one of these: it may well be an object, and the
// benefit of the doubt is what keeps it intact below.
function isDefinitelyNotObject(schema: JsonSchema): boolean {
	const type = (schema as { readonly type?: unknown }).type;
	if (typeof type === "string") return type !== "object";
	if (Array.isArray(type)) return !type.includes("object");
	const branches = schema.anyOf ?? schema.oneOf;
	return (
		Array.isArray(branches) && branches.length > 0 && branches.every(isDefinitelyNotObject)
	);
}

// A command's declared input becomes the tool's parameter schema. It is passed
// on as declared unless it definitively cannot be an object — a string, a
// number, a list, a union of those — in which case it is wrapped in a single
// `input` parameter, because a tool's parameters are always an object.
//
// The test is "provably not an object", not "not explicitly an object", and the
// difference matters: `JSONSchema.make` emits `$defs` beside a `$ref` root for a
// recursive or named schema, and those `#/$defs/...` pointers resolve from the
// document root. Wrapping such a schema would move the root out from under its
// own references and leave them dangling. An unwrapped schema is at worst the
// one the author declared; a rewritten one can be broken.
//
// `$schema` is dropped either way — it is a dialect marker, and some harnesses
// reject unknown keys beside the schema they read.
function toolParametersFor(inputSchema: JsonSchema): {
	readonly parameters: JsonSchema;
	readonly wrapped: boolean;
} {
	const { $schema: _dialect, ...schema } = inputSchema as JsonSchema & {
		readonly $schema?: unknown;
	};
	if (!isDefinitelyNotObject(schema)) return { parameters: schema, wrapped: false };
	return {
		parameters: {
			type: "object",
			properties: { input: schema },
			required: ["input"],
			additionalProperties: false,
		},
		wrapped: true,
	};
}

export function createTendPiExtension(
	client: TendWireClient,
	options: TendPiExtensionOptions = {},
) {
	return (pi: PiExtensionApi): void => {
		const activityRuntime = options.activity ?? defaultActivityRuntime;
		const appearanceRuntime = options.appearance ?? defaultAppearanceRuntime;
		let activityBinding: ReturnType<typeof bindActivity> | undefined;
		// The names this extension has actually put on the session — added after
		// the harness accepts one, so a rejected registration never leaves a name
		// looking taken.
		const registeredToolNames = new Set<string>();
		const registerTool = (tool: PiToolDefinition) => {
			pi.registerTool(tool);
			registeredToolNames.add(tool.name);
		};

		// P1: a context injects tools into its sessions' agents. At session start
		// the extension asks the daemon what its own context offers and registers
		// each command as a tool the agent can call directly, named and described
		// by the command itself. Start of session only — a context reloaded
		// mid-session gets its new commands to the next session (design §1).
		const registerContextCommandTools = async (): Promise<void> => {
			const contextId = await readOwnContextId(client, activityRuntime.timeoutSignal());
			if (contextId === undefined) return;
			const descriptors = readCommandDescriptors(
				await client.listContextCommands(contextId, activityRuntime.timeoutSignal()),
			);
			// Every name the session already answers to, asked of the harness rather
			// than assumed: its own built-in tools and every other extension's, not
			// just the five above. A harness that cannot say keeps the names this
			// extension knows it registered. An injected tool that took one of these
			// would not sit beside it — pi's registry is keyed by name, so the last
			// writer wins and the shadowed tool is simply gone.
			const taken = new Set(registeredToolNames);
			for (const tool of pi.getAllTools?.() ?? []) {
				if (typeof tool?.name === "string") taken.add(tool.name);
			}
			// pi's registerTool is a map write and never refuses; another harness
			// might. One that does costs its own command and not the ones behind it,
			// and is still reported once the listing has been given its full chance.
			const refused: string[] = [];
			for (const descriptor of descriptors) {
				if (!isToolName(descriptor.id) || taken.has(descriptor.id)) continue;
				const { parameters, wrapped } = toolParametersFor(descriptor.inputSchema);
				try {
					registerTool({
						name: descriptor.id,
						label: descriptor.id,
						description: descriptor.description,
						parameters,
						execute: async (toolCallId, callParameters, signal) =>
							jsonResult(
								await client.invokeContextCommand(
									{
										contextId,
										commandId: descriptor.id,
										input: wrapped ? callParameters.input : callParameters,
										invocationId: toolCallId,
									},
									signal,
								),
							),
					});
					taken.add(descriptor.id);
				} catch {
					refused.push(descriptor.id);
				}
			}
			if (refused.length > 0) {
				throw new Error(
					`Tend could not register these context commands as tools: ${refused.join(", ")}.`,
				);
			}
		};
		const applyTheme = (context: PiThemeContext) => {
			const themeName = appearanceRuntime.read() === "dark"
				? "tend-paper-dark"
				: "tend-paper";
			const theme = context.ui.getTheme(themeName);
			if (theme !== undefined) context.ui.setTheme(theme);
		};
		pi.on("session_start", async (_event, context) => {
			activityBinding?.dispose();
			activityBinding = bindActivity(client, context, activityRuntime);
			applyTheme(context);
			// Session start waits for discovery, deliberately: the harness awaits
			// this handler, so the injected tools are there before the session is
			// usable rather than racing it. The cost is a bounded wait when Tend is
			// unresponsive — two requests, each with its own short timeout — never
			// an open-ended one.
			//
			// Tend being unreachable, unauthorized, or between context versions is
			// expected and stays quiet: the session keeps its theme, its activity,
			// and Tend's own tools, and simply carries no injected ones. An
			// unexpected *failure* — a mistake in this file, a harness that refuses
			// a registration — is left to reach the harness's extension-error
			// surface, which is the only thing that tells anyone a tool is missing
			// and why.
			//
			// An answer this code can absorb is absorbed on purpose and reaches
			// nothing: readCommandDescriptors degrades a non-array result to no
			// commands and drops entries missing an id, a description, or an object
			// input schema, and readOwnContextId no-ops on a snapshot without a
			// self. That tolerance is deliberate — a daemon a version ahead should
			// cost the tools it cannot describe, not the session. It also means most
			// protocol drift lands there rather than here, so a tool that is
			// silently missing is a question for those two readers first.
			await registerContextCommandTools().catch((error: unknown) => {
				if (error instanceof TendWireError) return;
				throw error;
			});
		});
		pi.on("agent_start", (_event, context) => {
			applyTheme(context);
			activityBinding?.setBase("running");
		});
		pi.on("agent_end", () => activityBinding?.setBase("idle"));
		pi.on("session_shutdown", () => {
			activityBinding?.dispose();
			activityBinding = undefined;
		});

		registerTool({
			name: "tend_inspect",
			label: "Inspect Tend",
			description: "Inspect the current Tend team, contexts, sessions, and available context commands.",
			parameters: {
				type: "object",
				properties: {
					contextCursor: { type: "string", description: "Context cursor returned by a previous inspection." },
					contextLimit: { type: "integer", description: "Context page size from 1 through 4.", minimum: 1, maximum: 4 },
					cursor: { type: "string", description: "Opaque cursor returned by a previous inspection." },
					limit: { type: "integer", description: "Session page size from 1 through 64.", minimum: 1, maximum: 64 },
				},
				additionalProperties: false,
			},
			execute: async (_toolCallId, parameters, signal) =>
				jsonResult(
					await client.inspect(
						{
							...(parameters.contextCursor === undefined ? {} : { contextCursor: parameters.contextCursor as string }),
							...(parameters.contextLimit === undefined ? {} : { contextLimit: parameters.contextLimit as number }),
							...(parameters.cursor === undefined ? {} : { cursor: parameters.cursor as string }),
							...(parameters.limit === undefined ? {} : { limit: parameters.limit as number }),
						},
						signal,
					),
				),
		});

		registerTool({
			name: "tend_invoke_context_command",
			label: "Invoke Tend Context Command",
			description: "Invoke a command exposed by a Tend context using JSON input.",
			parameters: {
				type: "object",
				properties: {
					contextId: { type: "string", description: "Target Tend context ID." },
					commandId: { type: "string", description: "Command ID returned by tend_inspect." },
					input: { description: "JSON input accepted by the context command." },
				},
				required: ["contextId", "commandId", "input"],
				additionalProperties: false,
			},
			execute: async (toolCallId, parameters, signal) =>
				jsonResult(
					await client.invokeContextCommand(
						{
							contextId: parameters.contextId as string,
							commandId: parameters.commandId as string,
							input: parameters.input,
							invocationId: toolCallId,
						},
						signal,
					),
				),
		});

		registerTool({
			name: "tend_render_artifact",
			label: "Render Tend Artifact",
			description: "Create, revise, or archive one durable generic UI artifact owned by this exact Tend session. Use the returned revision for later updates.",
			parameters: {
				oneOf: [
					{
						type: "object",
						properties: {
							action: { type: "string", const: "inspect" },
						},
						required: ["action"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "create" },
							artifactId: { type: "string", pattern: artifactIdentityPattern },
							title: { type: "string", minLength: 1, maxLength: 120, pattern: artifactTitlePattern },
							document: artifactDocumentSchema,
						},
						required: ["action", "artifactId", "title", "document"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "update" },
							artifactId: { type: "string", pattern: artifactIdentityPattern },
							expectedRevision: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
							title: { type: "string", minLength: 1, maxLength: 120, pattern: artifactTitlePattern },
							document: artifactDocumentSchema,
						},
						required: ["action", "artifactId", "expectedRevision"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "archive" },
							artifactId: { type: "string", pattern: artifactIdentityPattern },
							expectedRevision: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
						},
						required: ["action", "artifactId", "expectedRevision"],
						additionalProperties: false,
					},
				],
			},
			execute: async (_toolCallId, parameters, signal) =>
				jsonResult(
					parameters.action === "inspect"
						? await client.inspectArtifacts(signal)
						: await client.manageArtifact(
							parameters as unknown as TendArtifactCommand,
							signal,
						),
				),
		});

		registerTool({
			name: "tend_manage_session",
			label: "Manage Tend Session",
			description: "Set your own Tend status, or send input to, rename, transfer, or archive an exact Tend session. Input delivery is best effort and does not imply acknowledgment.",
			parameters: {
				oneOf: [
					{
						type: "object",
						properties: {
							action: { type: "string", const: "send-input" },
							targetSessionId: { type: "string", description: "Exact stable Tend session ID." },
							input: {
								type: "string",
								description: "One non-empty line of input to submit to the target session.",
								minLength: 1,
								maxLength: 3000,
								pattern: "^[^\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]*$",
							},
						},
						required: ["action", "targetSessionId", "input"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "transfer" },
							targetSessionId: { type: "string", description: "Exact stable Tend session ID." },
							toContextId: { type: "string", description: "Exact destination Tend context ID." },
						},
						required: ["action", "targetSessionId", "toContextId"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "archive" },
							targetSessionId: { type: "string", description: "Exact stable Tend session ID." },
						},
						required: ["action", "targetSessionId"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "set-display-name" },
							targetSessionId: { type: "string", description: "Exact stable Tend session ID." },
							displayName: {
								oneOf: [
									{
										type: "string",
										minLength: 1,
										maxLength: 80,
										pattern: sessionDisplayNamePattern,
									},
									{ type: "null" },
								],
								description: "Trimmed display name, or null to show the stable session ID.",
							},
						},
						required: ["action", "targetSessionId", "displayName"],
						additionalProperties: false,
					},
					{
						type: "object",
						properties: {
							action: { type: "string", const: "set-status" },
							status: {
								oneOf: [
									{
										type: "string",
										minLength: 1,
										maxLength: 160,
										pattern: sessionDisplayNamePattern,
									},
									{ type: "null" },
								],
								description: "Your current Tend status line, or null to clear it.",
							},
						},
						required: ["action", "status"],
						additionalProperties: false,
					},
				],
			},
			execute: async (_toolCallId, parameters, signal) => {
				let command: TendManageSessionCommand;
				switch (parameters.action) {
					case "send-input":
						command = {
							action: "send-input",
							targetSessionId: parameters.targetSessionId as string,
							input: parameters.input as string,
						};
						break;
					case "transfer":
						command = {
							action: "transfer",
							targetSessionId: parameters.targetSessionId as string,
							toContextId: parameters.toContextId as string,
						};
						break;
					case "archive":
						command = {
							action: "archive",
							targetSessionId: parameters.targetSessionId as string,
						};
						break;
					case "set-display-name":
						command = {
							action: "set-display-name",
							targetSessionId: parameters.targetSessionId as string,
							displayName: parameters.displayName as string | null,
						};
						break;
					case "set-status":
						if (
							parameters.status !== null &&
							!isSessionAgentStatus(parameters.status)
						) {
							throw new Error("Invalid Tend session status.");
						}
						command = {
							action: "set-status",
							status: parameters.status as string | null,
						};
						break;
					default:
						throw new Error("Invalid Tend session action.");
				}
				return jsonResult(await client.manageSession(command, signal));
			},
		});

		registerTool({
			name: "board_update",
			label: "Update Tend Board",
			description: BOARD_UPDATE_DESCRIPTION,
			parameters: {
				type: "object",
				properties: {
					components: {
						type: "array",
						description: BOARD_COMPONENTS_DESCRIPTION,
						items: {
							type: "object",
							properties: {
								type: { type: "string", pattern: componentTypePattern },
								properties: { type: "object", additionalProperties: true },
								children: {
									type: "array",
									items: { type: "object", additionalProperties: true },
								},
							},
							required: ["type"],
							additionalProperties: false,
						},
					},
				},
				required: ["components"],
				additionalProperties: false,
			},
			execute: async (_toolCallId, parameters, signal) => {
				try {
					return jsonResult(
						await updateBoard(
							client,
							(parameters.components ?? []) as readonly BoardInputComponent[],
							signal,
						),
					);
				} catch (error) {
					// A rejected board is correctable, so it comes back as tool
					// output the agent reads, not as a thrown tool failure it
					// never sees the body of. Transport failures still throw.
					if (!(error instanceof BoardValidationError)) throw error;
					return {
						content: [{ type: "text", text: error.message }],
						details: { ok: false, error: error.message, problems: error.problems },
					};
				}
			},
		});
	};
}

const extension = createTendPiExtension(createDefaultTendWireClient());

export default extension;
