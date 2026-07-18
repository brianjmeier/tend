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
	readonly items?: JsonSchema;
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
const MAX_BOARD_COMPONENTS = 512;
const MAX_BOARD_CONFLICT_RETRIES = 3;

// The fixed vocabulary a board author may use: the step-1 hand-voice types,
// layout composition, and the existing print components. `type` is a closed
// enum here (no workflow-named component may ever join it, per the anti-coupling
// rule); the daemon stays an open document store, so this gate lives in the sugar.
const boardComponentTypes = new Set<string>([
	// hand-voice board vocabulary
	"note",
	"plan",
	"pin",
	"sketch",
	"ask",
	"session-ref",
	"context-ref",
	"group",
	// layout composition
	"stack",
	"row",
	// existing print components
	"heading",
	"prose",
	"markdown",
	"callout",
	"code",
	"table",
	"list",
	"metric",
	"chart",
	"diagram",
	"image",
	"divider",
	"text-input",
	"select",
	"checkbox",
	"button",
]);

interface BoardInputComponent {
	readonly type: string;
	readonly properties?: Readonly<Record<string, unknown>>;
	readonly children?: readonly BoardInputComponent[];
}

// Compile a semantic component list into an ArtifactDocument: a root `stack`
// wraps the top-level list and every component gets a stable id from its
// position path (`c0`, `c0-1`, …), so the same list always compiles identically.
// Layout is composition — nesting under row/stack/group is the only layout knob.
export function compileBoardDocument(
	components: readonly BoardInputComponent[],
): TendArtifactDocument {
	const compiled: TendArtifactDocument["components"][number][] = [];
	const walk = (node: BoardInputComponent, id: string): void => {
		if (typeof node !== "object" || node === null || Array.isArray(node)) {
			throw new Error("Invalid Tend board component.");
		}
		if (!boardComponentTypes.has(node.type)) {
			throw new Error(`Unsupported Tend board component type: ${String(node.type)}`);
		}
		if (compiled.length + 1 >= MAX_BOARD_COMPONENTS) {
			throw new Error("A Tend board carries at most 512 components.");
		}
		const childIds: string[] = [];
		const children = node.children;
		if (children !== undefined) {
			if (!Array.isArray(children)) throw new Error("Invalid Tend board children.");
			children.forEach((child, index) => {
				const childId = `${id}-${index}`;
				childIds.push(childId);
				walk(child, childId);
			});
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
		walk(node, id);
	});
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
	on(
		event: "session_start" | "session_shutdown" | "agent_start" | "agent_end",
		handler: PiSessionStartHandler,
	): void;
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

interface PiSessionStartEvent {
	readonly reason?: string;
}

export type PiSessionStartHandler = (
	event: PiSessionStartEvent,
	context: PiThemeContext,
) => void | Promise<void>;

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

const defaultAppearanceRuntime: TendPiAppearanceRuntime = {
	read: () => {
		try {
			const value = JSON.parse(
				readFileSync(
					join(
						homedir(),
						"Library",
						"Application Support",
						"dev.michiadas.tend",
						"settings.json",
					),
					"utf8",
				),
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

export function createTendPiExtension(
	client: TendWireClient,
	options: TendPiExtensionOptions = {},
) {
	return (pi: PiExtensionApi): void => {
		const activityRuntime = options.activity ?? defaultActivityRuntime;
		const appearanceRuntime = options.appearance ?? defaultAppearanceRuntime;
		let activityBinding: ReturnType<typeof bindActivity> | undefined;
		const applyTheme = (context: PiThemeContext) => {
			const themeName = appearanceRuntime.read() === "dark"
				? "tend-paper-dark"
				: "tend-paper";
			const theme = context.ui.getTheme(themeName);
			if (theme !== undefined) context.ui.setTheme(theme);
		};
		pi.on("session_start", (_event, context) => {
			activityBinding?.dispose();
			activityBinding = bindActivity(client, context, activityRuntime);
			applyTheme(context);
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

		pi.registerTool({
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

		pi.registerTool({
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

		pi.registerTool({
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

		pi.registerTool({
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

		pi.registerTool({
			name: "board_update",
			label: "Update Tend Board",
			description:
				"Create or replace this session's board — the durable handwriting-and-references surface the user glances at. Pass the ordered semantic component list; Tend compiles the document, owns stable component ids, and retries on revision conflict. Component types: note, plan, pin, sketch, ask, session-ref, context-ref, group, stack, row, and the print components (heading, prose, markdown, callout, code, table, list, metric, chart, diagram, image, divider, text-input, select, checkbox, button). Compose layout by nesting children under row, stack, or group — there are no fixed zones.",
			parameters: {
				type: "object",
				properties: {
					components: {
						type: "array",
						description:
							"Ordered board components. Each is { type, properties?, children? }; children nest recursively for composition.",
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
			execute: async (_toolCallId, parameters, signal) =>
				jsonResult(
					await updateBoard(
						client,
						(parameters.components ?? []) as readonly BoardInputComponent[],
						signal,
					),
				),
		});
	};
}

const extension = createTendPiExtension(createDefaultTendWireClient());

export default extension;
