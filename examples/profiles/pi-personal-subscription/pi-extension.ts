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
const MAX_BOARD_CONFLICT_RETRIES = 3;
const MAX_REPORTED_PROBLEMS = 12;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

// ————— the canvas board —————
// The successor board: one shared drawing surface. There is no component
// vocabulary — agent and user mark the same space with the same five element
// kinds, and what a mark means is decided by whoever looks at the board,
// never by the format. Structurally identical to the canvas grammar in
// src/board.ts — that copy governs the daemon's marks rail, this one ships
// inside the profile (a profile cannot import from src/); the shrunken
// board-parity.test.ts is what keeps the two honest.

const CANVAS_HAND_BACK_ACTION_ID = "canvas.hand-back";
const MAX_CANVAS_ELEMENTS = 256;
const MAX_CANVAS_STROKE_POINTS = 512;
const MAX_CANVAS_TEXT_LENGTH = 300;
const CANVAS_COORDINATE_LIMIT = 4000;

const isCanvasCoordinate = (value: unknown): boolean =>
	typeof value === "number" &&
	Number.isInteger(value) &&
	value >= 0 &&
	value <= CANVAS_COORDINATE_LIMIT;

const isCanvasSpan = (value: unknown): boolean =>
	typeof value === "number" &&
	Number.isInteger(value) &&
	value >= 1 &&
	value <= CANVAS_COORDINATE_LIMIT;

const isCanvasColor = (value: unknown): boolean =>
	typeof value === "string" &&
	/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value);

const isCanvasAuthor = (value: unknown): boolean => value === "user" || value === "agent";

const isCanvasPoints = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length >= 2 &&
	value.length <= MAX_CANVAS_STROKE_POINTS &&
	value.every(
		(point) =>
			Array.isArray(point) &&
			point.length === 2 &&
			isCanvasCoordinate(point[0]) &&
			isCanvasCoordinate(point[1]),
	);

const canvasElementKeys: Readonly<Record<string, ReadonlySet<string>>> = {
	stroke: new Set(["kind", "points", "width", "color", "author"]),
	// `mono` is the machine voice — a pinned receipt prints, a note is handwritten.
	text: new Set(["kind", "x", "y", "text", "size", "color", "author", "mono"]),
	rect: new Set(["kind", "x", "y", "w", "h", "color", "author"]),
	ellipse: new Set(["kind", "x", "y", "w", "h", "color", "author"]),
	arrow: new Set(["kind", "x1", "y1", "x2", "y2", "color", "author"]),
};

export function isCanvasElement(candidate: unknown): boolean {
	if (!isRecord(candidate) || typeof candidate.kind !== "string") return false;
	const allowed = canvasElementKeys[candidate.kind];
	if (allowed === undefined) return false;
	if (!Object.keys(candidate).every((key) => allowed.has(key))) return false;
	if (candidate.color !== undefined && !isCanvasColor(candidate.color)) return false;
	if (candidate.author !== undefined && !isCanvasAuthor(candidate.author)) return false;
	switch (candidate.kind) {
		case "stroke":
			return (
				isCanvasPoints(candidate.points) &&
				(candidate.width === undefined ||
					(typeof candidate.width === "number" &&
						Number.isInteger(candidate.width) &&
						candidate.width >= 1 &&
						candidate.width <= 24))
			);
		case "text":
			return (
				isCanvasCoordinate(candidate.x) &&
				isCanvasCoordinate(candidate.y) &&
				typeof candidate.text === "string" &&
				candidate.text.length > 0 &&
				candidate.text.length <= MAX_CANVAS_TEXT_LENGTH &&
				!/[\u0000-\u001f\u007f]/.test(candidate.text) &&
				(candidate.mono === undefined || typeof candidate.mono === "boolean") &&
				(candidate.size === undefined ||
					(typeof candidate.size === "number" &&
						Number.isInteger(candidate.size) &&
						candidate.size >= 10 &&
						candidate.size <= 72))
			);
		case "rect":
		case "ellipse":
			return (
				isCanvasCoordinate(candidate.x) &&
				isCanvasCoordinate(candidate.y) &&
				isCanvasSpan(candidate.w) &&
				isCanvasSpan(candidate.h)
			);
		default:
			return (
				isCanvasCoordinate(candidate.x1) &&
				isCanvasCoordinate(candidate.y1) &&
				isCanvasCoordinate(candidate.x2) &&
				isCanvasCoordinate(candidate.y2)
			);
	}
}

const isCanvasExtent = (value: unknown): boolean =>
	typeof value === "number" &&
	Number.isInteger(value) &&
	value >= 100 &&
	value <= CANVAS_COORDINATE_LIMIT;

// A rejected board is correctable: every problem in one pass, each naming the
// element, what is wrong, and what to write instead. Same shape the component
// compiler had — the vocabulary died, the manners survive.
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

const CANVAS_ELEMENT_GRAMMAR =
	'{kind:"stroke",points:[[x,y],…≤512],width?,color?} | {kind:"text",x,y,text,size?,color?,mono?} | {kind:"rect"|"ellipse",x,y,w,h,color?} | {kind:"arrow",x1,y1,x2,y2,color?} — integer geometry in the board space (default 800×500, limit 4000), color "#rrggbb", author user|agent, at most 256 elements on the board';

/**
 * The single-canvas board document. Every draw — full or delta — lands here,
 * so the reserved board is always exactly one canvas wearing the fixed
 * hand-back action id.
 */
export function buildCanvasBoardDocument(
	elements: readonly unknown[],
	options: { label?: string; width?: number; height?: number } = {},
): TendArtifactDocument {
	const problems: string[] = [];
	if (elements.length > MAX_CANVAS_ELEMENTS) {
		problems.push(`the board holds at most ${MAX_CANVAS_ELEMENTS} elements — erase before adding`);
	}
	elements.forEach((element, index) => {
		if (!isCanvasElement(element)) {
			problems.push(`elements[${index}] is not valid canvas grammar: ${CANVAS_ELEMENT_GRAMMAR}`);
		}
	});
	if (options.label !== undefined && typeof options.label !== "string") {
		problems.push("`label` must be a string");
	}
	for (const side of ["width", "height"] as const) {
		if (options[side] !== undefined && !isCanvasExtent(options[side])) {
			problems.push(`\`${side}\` must be an integer from 100 through 4000`);
		}
	}
	if (problems.length > 0) throw new BoardValidationError(problems);
	return {
		version: 1,
		rootComponentId: "root",
		components: [
			{ id: "root", type: "stack", children: ["surface"] },
			{
				id: "surface",
				type: "canvas",
				properties: {
					// Admitted element by element above; the daemon re-validates on write.
					elements: elements as unknown,
					actionId: CANVAS_HAND_BACK_ACTION_ID,
					...(options.label === undefined ? {} : { label: options.label }),
					...(options.width === undefined ? {} : { width: options.width }),
					...(options.height === undefined ? {} : { height: options.height }),
				},
			},
		],
		data: {},
	};
}

// The current revision of the active reserved board, if one exists.
function activeBoardRevision(inspected: unknown): number | undefined {
	if (!Array.isArray(inspected)) return undefined;
	for (const entry of inspected) {
		if (
			isRecord(entry) &&
			entry.artifactId === BOARD_ARTIFACT_ID &&
			entry.lifecycle === "active" &&
			typeof entry.revision === "number"
		) {
			return entry.revision;
		}
	}
	return undefined;
}

export interface ActiveBoardCanvas {
	readonly revision: number;
	readonly elements: readonly unknown[];
	readonly label?: string;
	readonly width?: number;
	readonly height?: number;
}

// The canvas state of the active reserved board. A legacy component board (or
// none at all) returns undefined — the next draw replaces it wholesale, which
// is the whole migration story.
export function activeBoardCanvas(inspected: unknown): ActiveBoardCanvas | undefined {
	if (!Array.isArray(inspected)) return undefined;
	for (const entry of inspected) {
		if (
			!isRecord(entry) ||
			entry.artifactId !== BOARD_ARTIFACT_ID ||
			entry.lifecycle !== "active" ||
			typeof entry.revision !== "number" ||
			!isRecord(entry.document)
		) {
			continue;
		}
		const components = entry.document.components;
		if (!Array.isArray(components)) return undefined;
		const canvases = components.filter(
			(component): component is Record<string, unknown> =>
				isRecord(component) && component.type === "canvas",
		);
		if (canvases.length !== 1) return undefined;
		const properties = canvases[0]!.properties;
		if (!isRecord(properties) || !Array.isArray(properties.elements)) return undefined;
		return {
			revision: entry.revision,
			elements: properties.elements,
			...(typeof properties.label === "string" ? { label: properties.label } : {}),
			...(typeof properties.width === "number" ? { width: properties.width } : {}),
			...(typeof properties.height === "number" ? { height: properties.height } : {}),
		};
	}
	return undefined;
}

export interface BoardDrawInput {
	readonly add?: readonly unknown[];
	readonly removeIndexes?: readonly number[];
	readonly clear?: boolean;
	readonly label?: string;
	readonly width?: number;
	readonly height?: number;
}

/**
 * Draw on the reserved board by delta: the model sends only what changed; this
 * function shoulders the read-merge-write so the working agent never re-emits
 * (or re-reads) the whole board just to add three strokes. Owns the
 * optimistic-revision retry loop; a conflict while erase indexes are in hand
 * is surfaced as a correctable error instead of guessing what the indexes
 * point at now.
 */
export async function drawOnBoard(
	client: TendWireClient,
	input: BoardDrawInput,
	signal: AbortSignal | undefined,
): Promise<{ readonly revision: number | undefined; readonly elements: readonly unknown[] }> {
	for (let attempt = 0; ; attempt += 1) {
		const inspected = await client.inspectArtifacts(signal);
		const revision = activeBoardRevision(inspected);
		const state = activeBoardCanvas(inspected);
		const base = input.clear === true || state === undefined ? [] : state.elements;
		const removals = input.removeIndexes ?? [];
		const outOfRange = removals.filter(
			(index) => !Number.isInteger(index) || index < 0 || index >= base.length,
		);
		if (outOfRange.length > 0) {
			throw new BoardValidationError([
				`removeIndexes ${JSON.stringify(outOfRange)} are not on the board (it holds ${base.length} elements) — call board_look and try again`,
			]);
		}
		const removeSet = new Set(removals);
		const merged = [
			...base.filter((_, index) => !removeSet.has(index)),
			...(input.add ?? []).map((element) =>
				isRecord(element) && element.author === undefined
					? { ...element, author: "agent" }
					: element,
			),
		];
		const document = buildCanvasBoardDocument(merged, {
			...(input.label !== undefined
				? { label: input.label }
				: state?.label !== undefined
					? { label: state.label }
					: {}),
			...(input.width !== undefined
				? { width: input.width }
				: state?.width !== undefined
					? { width: state.width }
					: {}),
			...(input.height !== undefined
				? { height: input.height }
				: state?.height !== undefined
					? { height: state.height }
					: {}),
		});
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
			const result = await client.manageArtifact(command, signal);
			const landed =
				isRecord(result) && typeof result.revision === "number"
					? result.revision
					: undefined;
			return { revision: landed, elements: merged };
		} catch (error) {
			const code = error instanceof TendWireError ? error.code : undefined;
			const isConflict =
				code === "artifact-revision-conflict" || code === "artifact-already-exists";
			if (!isConflict || attempt >= MAX_BOARD_CONFLICT_RETRIES) throw error;
			if (removals.length > 0) {
				throw new BoardValidationError([
					"the board moved while you drew (the user may have handed marks back) — call board_look, then draw again with fresh indexes",
				]);
			}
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
	readonly board?: TendPiBoardRuntime;
}

export interface TendPiBoardRuntime {
	readonly enabled: () => boolean;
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

// The same settings file the appearance runtime reads, asked a different
// question. The board is experimental and opt-in, so absent means off — and so
// does any failure to read: an unreadable settings file must not hand an agent
// an experimental surface nobody asked for.
const defaultBoardRuntime: TendPiBoardRuntime = {
	enabled: () => {
		try {
			const value = JSON.parse(
				readFileSync(tendSettingsPath(), "utf8"),
			) as { readonly boardEnabled?: unknown };
			return value.boardEnabled === true;
		} catch {
			return false;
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
		const boardRuntime = options.board ?? defaultBoardRuntime;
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

		// Prop 2, behind the settings flag: with the board off the agent is
		// never given the tools to draw on one. Read once, at extension load, so
		// a flip applies to the next session rather than mid-conversation.
		if (boardRuntime.enabled()) {
			// What the agent saw last — element JSON, exact — so board_look answers
			// "what changed" without the model ever re-reading the whole board. One
			// cursor per extension instance, i.e. per session.
			let boardLookCursor: readonly string[] | undefined;
			const elementKey = (element: unknown): string => JSON.stringify(element);
			const asMultiset = (keys: readonly string[]): Map<string, number> => {
				const counts = new Map<string, number>();
				for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
				return counts;
			};

			registerTool({
				name: "board_update",
				label: "Draw on the Tend Board",
				description:
					'Draw on this session\'s board — one shared canvas you and the user both mark; the durable surface they glance at. Deltas only: `add` appends elements, `removeIndexes` erases by the indexes board_look reports, `clear` wipes first. There is no component vocabulary — meaning lives in the marks; write words with text elements. The user draws back: their marks land as author:"user" elements and a [Tend artifact interaction] line with actionId canvas.hand-back arrives as input — call board_look to see what changed, and treat erasures of your marks as feedback. Invalid elements are rejected whole with a message naming the fix.',
				parameters: {
					type: "object",
					properties: {
						add: {
							type: "array",
							description: `Elements to append: ${CANVAS_ELEMENT_GRAMMAR}`,
							items: { type: "object", additionalProperties: true },
						},
						removeIndexes: {
							type: "array",
							description: "Indexes (from board_look) of elements to erase.",
							items: { type: "integer", minimum: 0 },
						},
						clear: { type: "boolean", description: "Wipe the board before adding." },
						label: { type: "string", description: "A short handwritten caption under the board." },
						width: { type: "integer", minimum: 100, maximum: 4000 },
						height: { type: "integer", minimum: 100, maximum: 4000 },
					},
					required: [],
					additionalProperties: false,
				},
				execute: async (_toolCallId, parameters, signal) => {
					try {
						const drawn = await drawOnBoard(
							client,
							parameters as BoardDrawInput,
							signal,
						);
						// Its own marks are not news: the cursor moves with every draw.
						boardLookCursor = drawn.elements.map(elementKey);
						return jsonResult({
							ok: true,
							revision: drawn.revision,
							totalElements: drawn.elements.length,
						});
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

			registerTool({
				name: "board_look",
				label: "Look at the Tend Board",
				description:
					"Look at this session's board: what changed since you last looked or drew — the user's new marks and erasures, with indexes and authors — plus totals. Call this when a canvas.hand-back interaction arrives. Pass full:true for every element instead of the delta.",
				parameters: {
					type: "object",
					properties: {
						full: { type: "boolean", description: "Return every element, not just the delta." },
					},
					required: [],
					additionalProperties: false,
				},
				execute: async (_toolCallId, parameters, signal) => {
					const inspected = await client.inspectArtifacts(signal);
					const state = activeBoardCanvas(inspected);
					if (state === undefined) {
						return jsonResult({
							ok: true,
							board: "empty",
							note: "No canvas board yet — your first board_update starts it.",
						});
					}
					const keys = state.elements.map(elementKey);
					const before = asMultiset(boardLookCursor ?? []);
					const after = asMultiset(keys);
					const added: { index: number; element: unknown }[] = [];
					const seen = new Map<string, number>();
					state.elements.forEach((element, index) => {
						const key = keys[index]!;
						const already = (seen.get(key) ?? 0) + 1;
						seen.set(key, already);
						if (already > (before.get(key) ?? 0)) added.push({ index, element });
					});
					const removed: unknown[] = [];
					for (const [key, count] of before) {
						const remaining = after.get(key) ?? 0;
						for (let missing = 0; missing < count - remaining; missing += 1) {
							removed.push(JSON.parse(key));
						}
					}
					boardLookCursor = keys;
					return jsonResult({
						ok: true,
						revision: state.revision,
						width: state.width ?? 800,
						height: state.height ?? 500,
						...(state.label === undefined ? {} : { label: state.label }),
						totalElements: state.elements.length,
						addedSinceYourLastLook: added,
						removedSinceYourLastLook: removed,
						...(parameters.full === true
							? {
									allElements: state.elements.map((element, index) => ({
										index,
										element,
									})),
								}
							: {}),
					});
				},
			});
		}
	};
}

const extension = createTendPiExtension(createDefaultTendWireClient());

export default extension;
