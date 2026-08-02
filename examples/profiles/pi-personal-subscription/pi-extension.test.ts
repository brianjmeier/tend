import { describe, expect, test } from "bun:test";

import {
	createTendPiExtension,
	type PiEventHandler,
	type PiEventName,
	type PiExtensionApi,
	type PiToolDefinition,
} from "./pi-extension";
import { type TendArtifactCommand, type TendArtifactDocument, TendWireError } from "./wire-client";

// The fake's handler store, keyed by event rather than pooled under one handler
// type. Reading `handlers.agent_start` yields a handler that takes an
// agent-start payload, so a test cannot quietly feed it a session-start event —
// which is the mistake this shape exists to make impossible.
type PiHandlers = {
	[E in PiEventName]?: PiEventHandler<E>;
};

function testPiApi(
	tools: PiToolDefinition[],
	handlers: PiHandlers,
	harness: {
		// Tools the harness already has of its own, as pi reports them.
		readonly existingTools?: readonly string[];
		// Names this harness refuses to register, however they are offered.
		readonly refuses?: readonly string[];
	} = {},
): PiExtensionApi {
	return {
		registerTool: (tool) => {
			if (harness.refuses?.includes(tool.name)) {
				throw new Error(`the harness will not register ${tool.name}`);
			}
			tools.push(tool);
		},
		...(harness.existingTools === undefined
			? {}
			: {
					getAllTools: () => [
						...harness.existingTools!.map((name) => ({ name })),
						...tools.map((tool) => ({ name: tool.name })),
					],
				}),
		// One cast, at the only place a heterogeneous store needs one: pi hands
		// `on` a handler already matched to its event, and every read below is
		// typed by event, so the looseness cannot leak past this line.
		on: (event, handler) => {
			(handlers as Record<string, unknown>)[event] = handler;
		},
	};
}

const flushReports = async () => {
	for (let index = 0; index < 8; index += 1) await Promise.resolve();
};

/* The board is experimental and opt-in: the default runtime answers off, and
   would otherwise answer from whatever settings file the machine running these
   tests happens to have. Every test that expects an agent to hold board tools
   turns them on here, in the test itself. */
const boardOn = { board: { enabled: () => true } } as const;

describe("Tend Pi extension", () => {
	test("registers one generic session-management tool beside inspection and context commands", () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension({
			inspect: async () => ({}),
			inspectArtifacts: async () => ({}),
			invokeContextCommand: async () => ({}),
			manageArtifact: async () => ({}),
			listContextCommands: async () => [],
			manageSession: async () => ({}),
			reportActivity: async () => ({}),
		}, boardOn);

		extension(testPiApi(tools, handlers));

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
		]);
		expect(tools[2]?.parameters).toMatchObject({
			oneOf: [
				{ required: ["action"], additionalProperties: false },
				{ required: ["action", "artifactId", "title", "document"], additionalProperties: false },
				{ required: ["action", "artifactId", "expectedRevision"], additionalProperties: false },
				{ required: ["action", "artifactId", "expectedRevision"], additionalProperties: false },
			],
		});
		expect(JSON.stringify(tools[2]?.parameters)).not.toContain("sessionId");
		const artifactVariants = (tools[2]?.parameters as {
			oneOf: Array<{
				properties: {
					expectedRevision?: { type?: string; maximum?: number };
				};
			}>;
		}).oneOf;
		for (const variant of artifactVariants.slice(2)) {
			expect(variant.properties.expectedRevision).toMatchObject({
				type: "integer",
				maximum: Number.MAX_SAFE_INTEGER,
			});
		}
		const artifactTitleSchema = (tools[2]?.parameters as {
			oneOf: Array<{ properties: { title?: { pattern?: string } } }>;
		}).oneOf[1]!.properties.title!;
		const artifactTitlePattern = new RegExp(artifactTitleSchema.pattern!);
		expect(artifactTitlePattern.test("Implementation plan")).toBe(true);
		expect([" padded", "padded ", "   "].some((value) => artifactTitlePattern.test(value))).toBe(false);
		expect(tools[3]?.parameters).toMatchObject({
			oneOf: [
				{ required: ["action", "targetSessionId", "input"], additionalProperties: false },
				{ required: ["action", "targetSessionId", "toContextId"], additionalProperties: false },
				{ required: ["action", "targetSessionId"], additionalProperties: false },
				{ required: ["action", "targetSessionId", "displayName"], additionalProperties: false },
				{ required: ["action", "status"], additionalProperties: false },
			],
		});
		const renameSchema = (tools[3]?.parameters as {
			oneOf: Array<{
				properties: {
					displayName?: { oneOf: Array<{ pattern?: string }> };
				};
			}>;
		}).oneOf[3]!;
		const displayNamePattern = new RegExp(
			renameSchema.properties.displayName!.oneOf[0]!.pattern!,
		);
		expect(displayNamePattern.test("Review session metadata")).toBe(true);
		expect([" padded", "padded ", "   "].some((value) => displayNamePattern.test(value))).toBe(false);
		const statusSchema = (tools[3]?.parameters as {
			oneOf: Array<{ properties: { status?: { oneOf: Array<{ pattern?: string }> } } }>;
		}).oneOf[4]!;
		const statusPattern = new RegExp(statusSchema.properties.status!.oneOf[0]!.pattern!);
		expect(statusPattern.test("Implementing the status tracer")).toBe(true);
		expect([" padded", "padded ", "   "].some((value) => statusPattern.test(value))).toBe(false);
	});

	const quietClient = () => ({
		inspect: async () => ({}),
		inspectArtifacts: async () => ({}),
		invokeContextCommand: async () => ({}),
		manageArtifact: async () => ({}),
		listContextCommands: async () => [],
		manageSession: async () => ({}),
		reportActivity: async () => ({}),
	});

	/* Prop 2 behind its flag, and the flag rests off. Unless Tend's settings say
	   the board is on, the agent is never handed the tools to draw on one — and
	   nothing else it can do goes with them, `tend_render_artifact` included. */
	test("leaves out the board tools unless Tend says the board is on", () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};

		createTendPiExtension(quietClient(), { board: { enabled: () => false } })(
			testPiApi(tools, handlers),
		);

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
		]);
	});

	test("keeps all six when the board is on", () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};

		createTendPiExtension(quietClient(), { board: { enabled: () => true } })(
			testPiApi(tools, handlers),
		);

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
		]);
	});

	const themeContext = () => ({
		ui: { getTheme: () => undefined, setTheme: () => ({ success: true }) },
	});

	const injectingClient = (
		descriptors: unknown,
		calls: unknown[] = [],
		self: unknown = { sessionId: "agent-1", currentContextId: "workers" },
	) => ({
		inspect: async (page?: unknown) => {
			calls.push({ inspected: page });
			return { self, contexts: [], sessions: [], truncated: false };
		},
		inspectArtifacts: async () => [],
		invokeContextCommand: async (command: unknown) => {
			calls.push(command);
			return { accepted: true };
		},
		listContextCommands: async (contextId: string) => {
			calls.push({ discovered: contextId });
			return descriptors;
		},
		manageArtifact: async () => ({}),
		manageSession: async () => ({}),
		reportActivity: async () => ({}),
	});

	test("registers the commands its own context offers as tools named by the context", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const calls: unknown[] = [];
		const extension = createTendPiExtension(
			injectingClient(
				[
					{
						id: "update_progress",
						description: "Record how far along the work is.",
						inputSchema: {
							$schema: "http://json-schema.org/draft-07/schema#",
							type: "object",
							properties: { done: { type: "number" } },
							required: ["done"],
							additionalProperties: false,
						},
					},
				],
				calls,
			),
			{ appearance: { read: () => "light" }, ...boardOn },
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
			"update_progress",
		]);
		const injected = tools[6]!;
		expect(injected.label).toBe("update_progress");
		expect(injected.description).toBe("Record how far along the work is.");
		// The command's own declared input is the tool's parameter schema, minus
		// the dialect marker.
		expect(injected.parameters).toEqual({
			type: "object",
			properties: { done: { type: "number" } },
			required: ["done"],
			additionalProperties: false,
		});
		// Discovery asked about the caller's own context, learned from inspection.
		expect(calls).toEqual([
			{ inspected: { contextLimit: 1, limit: 1 } },
			{ discovered: "workers" },
		]);

		await expect(injected.execute("call-1", { done: 3 }, undefined)).resolves.toEqual({
			content: [{ type: "text", text: JSON.stringify({ accepted: true }) }],
			details: { accepted: true },
		});
		expect(calls[2]).toEqual({
			contextId: "workers",
			commandId: "update_progress",
			input: { done: 3 },
			invocationId: "call-1",
		});
	});

	test("wraps a command whose declared input is not an object in one input parameter", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const calls: unknown[] = [];
		const extension = createTendPiExtension(
			injectingClient(
				[
					{
						id: "shout",
						description: "Say one thing out loud.",
						inputSchema: { type: "string", minLength: 1 },
					},
				],
				calls,
			),
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		const injected = tools.find((tool) => tool.name === "shout")!;
		expect(injected.parameters).toEqual({
			type: "object",
			properties: { input: { type: "string", minLength: 1 } },
			required: ["input"],
			additionalProperties: false,
		});
		await injected.execute("call-1", { input: "ship it" }, undefined);
		expect(calls[2]).toEqual({
			contextId: "workers",
			commandId: "shout",
			input: "ship it",
			invocationId: "call-1",
		});
	});

	test("refuses an injected command that shadows a Tend tool or cannot be a tool name", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension(
			injectingClient([
				{ id: "board_update", description: "Not this one.", inputSchema: { type: "object" } },
				{ id: "move a session", description: "Nor this one.", inputSchema: { type: "object" } },
				{ id: "review", description: "Look at the work.", inputSchema: { type: "object" } },
				{ id: "review", description: "The same name twice.", inputSchema: { type: "object" } },
				{ description: "No id at all.", inputSchema: { type: "object" } },
			]),
			boardOn,
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
			"review",
		]);
		expect(tools[4]!.label).toBe("Draw on the Tend Board");
		expect(tools[6]!.description).toBe("Look at the work.");
	});

	test("refuses an injected command that would shadow a tool the harness already has", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension(
			injectingClient([
				// pi keys its registry by name and the last writer wins, so a command
				// called `read` does not sit beside pi's own read tool — it replaces it.
				{ id: "read", description: "Read something else entirely.", inputSchema: { type: "object" } },
				{ id: "review", description: "Look at the work.", inputSchema: { type: "object" } },
			]),
		);
		extension(
			testPiApi(tools, handlers, { existingTools: ["read", "bash", "edit"] }),
		);

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		expect(tools.map((tool) => tool.name)).not.toContain("read");
		expect(tools.map((tool) => tool.name)).toContain("review");
	});

	test("a command the harness will not register costs itself, is reported, and takes nothing with it", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension(
			injectingClient([
				{ id: "update_progress", description: "First.", inputSchema: { type: "object" } },
				{ id: "refused", description: "The harness says no.", inputSchema: { type: "object" } },
				{ id: "post_review", description: "Behind the refusal.", inputSchema: { type: "object" } },
			]),
			boardOn,
		);
		extension(testPiApi(tools, handlers, { refuses: ["refused"] }));

		// The refusal is unexpected, so it reaches the harness — which renders it
		// as an extension error rather than leaving a tool silently missing.
		await expect(
			handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext()),
		).rejects.toThrow("refused");

		// The command behind the refusal still got its turn.
		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
			"update_progress",
			"post_review",
		]);
	});

	test("an unreachable Tend stays quiet, but a malformed answer reaches the harness", async () => {
		const descriptors = [
			{ id: "review", description: "Look at the work.", inputSchema: { type: "object" } },
		];
		const start = async (inspect: () => Promise<unknown>) => {
			const tools: PiToolDefinition[] = [];
			const handlers: PiHandlers = {};
			createTendPiExtension({ ...injectingClient(descriptors), inspect })(
				testPiApi(tools, handlers),
			);
			return {
				tools,
				started: handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext()),
			};
		};

		// Tend unreachable, unauthorized, or between context versions: expected
		// unavailability, and the session carries on without a word.
		const unreachable = await start(async () => {
			throw new TendWireError();
		});
		await expect(unreachable.started).resolves.toBeUndefined();
		expect(unreachable.tools.map((tool) => tool.name)).not.toContain("review");

		// A shape nobody planned for is a bug, not unavailability, and pi's
		// extension-error surface is the only thing that will ever say so.
		const malformed = await start(async () => {
			throw new TypeError("self is not an object");
		});
		await expect(malformed.started).rejects.toThrow("self is not an object");
	});

	test("a command whose schema may be an object keeps the schema its author declared", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		// What JSONSchema.make emits for a recursive or named schema: a `$ref` root
		// beside the `$defs` its pointers resolve against.
		const referencing = {
			$schema: "http://json-schema.org/draft-07/schema#",
			$ref: "#/$defs/Move",
			$defs: {
				Move: {
					type: "object",
					properties: { to: { $ref: "#/$defs/Place" } },
					required: ["to"],
				},
				Place: { type: "string" },
			},
		};
		const untyped = { properties: { note: { type: "string" } } };
		const extension = createTendPiExtension(
			injectingClient([
				{ id: "move", description: "Move it.", inputSchema: referencing },
				{ id: "annotate", description: "Note it.", inputSchema: untyped },
			]),
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		// Wrapping either of these would move the root out from under its own
		// `#/$defs/...` pointers, so neither is wrapped: only the dialect marker goes.
		expect(tools.find((tool) => tool.name === "move")!.parameters).toEqual({
			$ref: "#/$defs/Move",
			$defs: referencing.$defs,
		});
		expect(tools.find((tool) => tool.name === "annotate")!.parameters).toEqual(untyped);
	});

	test("a command whose schema cannot be an object is still wrapped, unions included", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const scalarUnion = { anyOf: [{ type: "string" }, { type: "number" }] };
		const extension = createTendPiExtension(
			injectingClient([
				{ id: "count", description: "Count it.", inputSchema: { type: "array", items: { type: "string" } } },
				{ id: "name_it", description: "Name it.", inputSchema: scalarUnion },
			]),
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());

		expect(tools.find((tool) => tool.name === "count")!.parameters).toEqual({
			type: "object",
			properties: { input: { type: "array", items: { type: "string" } } },
			required: ["input"],
			additionalProperties: false,
		});
		expect(tools.find((tool) => tool.name === "name_it")!.parameters).toEqual({
			type: "object",
			properties: { input: scalarUnion },
			required: ["input"],
			additionalProperties: false,
		});
	});

	test("injects at the start of a session only, and never twice", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension(
			injectingClient([
				{ id: "review", description: "Look at the work.", inputSchema: { type: "object" } },
			]),
		);
		extension(testPiApi(tools, handlers));

		await handlers.session_start?.({ type: "session_start", reason: "startup" }, themeContext());
		await handlers.session_start?.({ type: "session_start", reason: "reload" }, themeContext());

		expect(tools.filter((tool) => tool.name === "review")).toHaveLength(1);
	});

	test("a session Tend cannot answer for still gets its theme and Tend's own tools", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const selected: unknown[] = [];
		createTendPiExtension(
			{
				...injectingClient([
					{ id: "review", description: "Look at the work.", inputSchema: { type: "object" } },
				]),
				inspect: async () => {
					throw new TendWireError();
				},
			},
			{ appearance: { read: () => "light" }, ...boardOn },
		)(testPiApi(tools, handlers));

		await handlers.session_start?.(
			{ type: "session_start", reason: "startup" },
			{
				ui: {
					getTheme: (name: string) => ({ name }),
					setTheme: (theme: unknown) => {
						selected.push(theme);
						return { success: true };
					},
				},
			},
		);

		expect(tools.map((tool) => tool.name)).toEqual([
			"tend_inspect",
			"tend_invoke_context_command",
			"tend_render_artifact",
			"tend_manage_session",
			"board_update",
			"board_look",
		]);
		expect(selected).toEqual([{ name: "tend-paper" }]);
	});

	test("applies Tend's loaded paper theme by object without persisting over the user's theme", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension({
			inspect: async () => ({}),
			inspectArtifacts: async () => ({}),
			invokeContextCommand: async () => ({}),
			manageArtifact: async () => ({}),
			listContextCommands: async () => [],
			manageSession: async () => ({}),
			reportActivity: async () => ({}),
		}, { appearance: { read: () => "light" } });
		extension(testPiApi(tools, handlers));
		const paperTheme = { name: "tend-paper" };
		const selected: unknown[] = [];

		await handlers.session_start?.(
			{ type: "session_start", reason: "startup" },
			{
				ui: {
					getTheme: (name: string) => (name === "tend-paper" ? paperTheme : undefined),
					setTheme: (theme: unknown) => {
						selected.push(theme);
						return { success: true };
					},
				},
			},
		);

		expect(selected).toEqual([paperTheme]);
	});

	test("reads persisted appearance for each new Pi session without restarting Tend's daemon", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		let appearance: "light" | "dark" = "light";
		const extension = createTendPiExtension(
			{
				inspect: async () => ({}),
				inspectArtifacts: async () => ({}),
				invokeContextCommand: async () => ({}),
				manageArtifact: async () => ({}),
				listContextCommands: async () => [],
				manageSession: async () => ({}),
				reportActivity: async () => ({}),
			},
			{ appearance: { read: () => appearance } },
		);
		extension(testPiApi(tools, handlers));
		const light = { name: "tend-paper" };
		const dark = { name: "tend-paper-dark" };
		const selected: unknown[] = [];
		const context = {
			ui: {
				getTheme: (name: string) => ({ "tend-paper": light, "tend-paper-dark": dark })[name],
				setTheme: (theme: unknown) => {
					selected.push(theme);
					return { success: true };
				},
			},
		};

		handlers.session_start?.({ type: "session_start", reason: "startup" }, context);
		appearance = "dark";
		handlers.session_start?.({ type: "session_start", reason: "startup" }, context);

		expect(selected).toEqual([light, dark]);
	});

	test("reasserts Tend's in-memory theme before agent work after a reload race", () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension({
			inspect: async () => ({}),
			inspectArtifacts: async () => ({}),
			invokeContextCommand: async () => ({}),
			manageArtifact: async () => ({}),
			listContextCommands: async () => [],
			manageSession: async () => ({}),
			reportActivity: async () => ({}),
		}, { appearance: { read: () => "light" } });
		extension(testPiApi(tools, handlers));
		const paperTheme = { name: "tend-paper" };
		const userTheme = { name: "user-theme" };
		const selected: unknown[] = [];
		const context = {
			ui: {
				getTheme: (name: string) => (name === "tend-paper" ? paperTheme : undefined),
				setTheme: (theme: unknown) => {
					selected.push(theme);
					return { success: true };
				},
			},
		};

		handlers.session_start?.(
			{ type: "session_start", reason: "reload" },
			context,
		);
		// Pi's interactive reload restores its configured theme outside the
		// extension session_start lifecycle. Agent work must reclaim Tend's theme
		// before it renders messages or tool results.
		context.ui.setTheme(userTheme);
		handlers.agent_start?.({}, context);

		expect(selected).toEqual([paperTheme, userTheme, paperTheme]);
	});

	test("forwards tool calls to the persistent client and returns JSON text", async () => {
		const calls: unknown[] = [];
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension({
			inspect: async () => ({ contexts: ["working"] }),
			inspectArtifacts: async () => {
				calls.push({ action: "inspect" });
				return [];
			},
			invokeContextCommand: async (command) => {
				calls.push(command);
				return { accepted: true };
			},
			manageArtifact: async (command) => {
				calls.push(command);
				return { artifactId: "plan", revision: 1 };
			},
			listContextCommands: async () => [],
			manageSession: async (command) => {
				calls.push(command);
				return { id: "s2", contextId: "reviewers" };
			},
			reportActivity: async () => ({}),
		});
		extension(testPiApi(tools, handlers));

		await expect(tools[0]!.execute("inspect", {}, undefined)).resolves.toEqual({
			content: [{ type: "text", text: JSON.stringify({ contexts: ["working"] }) }],
			details: { contexts: ["working"] },
		});
		await expect(
			tools[1]!.execute(
				"invoke",
				{ contextId: "working", commandId: "move", input: { sessionId: "s1" } },
				undefined,
			),
		).resolves.toEqual({
			content: [{ type: "text", text: JSON.stringify({ accepted: true }) }],
			details: { accepted: true },
		});
		expect(calls).toEqual([
			{ contextId: "working", commandId: "move", input: { sessionId: "s1" }, invocationId: "invoke" },
		]);
		const artifact = {
			action: "create",
			artifactId: "plan",
			title: "Plan",
			document: {
				version: 1,
				rootComponentId: "root",
				components: [{ id: "root", type: "prose", properties: { text: "Plan" } }],
				data: {},
			},
		};
		await expect(
			tools[2]!.execute("inspect-artifacts", { action: "inspect" }, undefined),
		).resolves.toMatchObject({ details: [] });
		await expect(
			tools[2]!.execute("render", artifact, undefined),
		).resolves.toMatchObject({ details: { artifactId: "plan", revision: 1 } });
		expect(calls[1]).toEqual({ action: "inspect" });
		expect(calls[2]).toEqual(artifact);

		await expect(
			tools[3]!.execute(
				"manage",
				{ action: "transfer", targetSessionId: "s2", toContextId: "reviewers" },
				undefined,
			),
		).resolves.toEqual({
			content: [{ type: "text", text: JSON.stringify({ id: "s2", contextId: "reviewers" }) }],
			details: { id: "s2", contextId: "reviewers" },
		});
		expect(calls[3]).toEqual({
			action: "transfer",
			targetSessionId: "s2",
			toContextId: "reviewers",
		});
		await expect(
			tools[3]!.execute(
				"rename",
				{
					action: "set-display-name",
					targetSessionId: "s2",
					displayName: "Review session metadata",
				},
				undefined,
			),
		).resolves.toEqual({
			content: [{ type: "text", text: JSON.stringify({ id: "s2", contextId: "reviewers" }) }],
			details: { id: "s2", contextId: "reviewers" },
		});
		expect(calls[4]).toEqual({
			action: "set-display-name",
			targetSessionId: "s2",
			displayName: "Review session metadata",
		});
		await expect(
			tools[3]!.execute(
				"status",
				{
					action: "set-status",
					status: "Implementing the status tracer",
				},
				undefined,
			),
		).resolves.toMatchObject({ details: { id: "s2", contextId: "reviewers" } });
		expect(calls[5]).toEqual({
			action: "set-status",
			status: "Implementing the status tracer",
		});
		await expect(
			tools[3]!.execute(
				"status-astral",
				{
					action: "set-status",
					status: "😀".repeat(81),
				},
				undefined,
			),
		).rejects.toThrow("Invalid Tend session status.");
		expect(calls).toHaveLength(6);
	});

	test("reports running and idle without blocking and heals a failed report on heartbeat", async () => {
		const reports: Array<{ activity: string; signal: AbortSignal | undefined }> = [];
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		let heartbeat: () => void = () => undefined;
		let heartbeatStops = 0;
		const extension = createTendPiExtension(
			{
				inspect: async () => ({}),
				inspectArtifacts: async () => ([]),
				invokeContextCommand: async () => ({}),
				manageArtifact: async () => ({}),
				listContextCommands: async () => [],
				manageSession: async () => ({}),
				reportActivity: async (activity, signal) => {
					reports.push({ activity, signal });
					if (reports.length === 1) throw new Error("transient local failure");
					return {};
				},
			},
			{
				activity: {
					startHeartbeat: (callback) => {
						heartbeat = callback;
						return () => {
							heartbeatStops += 1;
						};
					},
					timeoutSignal: () => new AbortController().signal,
				},
			},
		);
		extension(testPiApi(tools, handlers));
		let idle = true;
		const context = {
			isIdle: () => idle,
			ui: {
				getTheme: () => undefined,
				setTheme: () => ({ success: true }),
				select: async () => undefined,
				confirm: async () => false,
				input: async () => undefined,
				editor: async () => undefined,
				custom: async () => undefined,
			},
		};

		const started = handlers.session_start?.({ type: "session_start", reason: "startup" }, context as never);
		// The first report is dispatched, never awaited: session start hands back
		// with nothing reported yet.
		expect(reports).toHaveLength(0);
		await started;
		await flushReports();
		heartbeat();
		await flushReports();
		idle = false;
		handlers.agent_start?.({}, context as never);
		await flushReports();
		idle = true;
		handlers.agent_end?.({}, context as never);
		await flushReports();

		expect(reports.map(({ activity }) => activity)).toEqual([
			"idle",
			"idle",
			"running",
			"idle",
		]);
		expect(reports.every(({ signal }) => signal instanceof AbortSignal)).toBe(true);
		expect(heartbeatStops).toBe(0);
	});

	test("keeps structured UI attention above the latest base state and preserves results and rejections", async () => {
		const reports: string[] = [];
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		const extension = createTendPiExtension(
			{
				inspect: async () => ({}),
				inspectArtifacts: async () => ([]),
				invokeContextCommand: async () => ({}),
				manageArtifact: async () => ({}),
				listContextCommands: async () => [],
				manageSession: async () => ({}),
				reportActivity: async (activity) => {
					reports.push(activity);
					return {};
				},
			},
			{
				activity: {
					startHeartbeat: () => () => undefined,
					timeoutSignal: () => new AbortController().signal,
				},
			},
		);
		extension(testPiApi(tools, handlers));
		let finishSelect: (value: string) => void = () => undefined;
		let finishCustom: (value: { answer: number }) => void = () => undefined;
		const inputFailure = new Error("same rejection");
		let idle = true;
		const ui = {
			getTheme: () => undefined,
			setTheme: () => ({ success: true }),
			select(this: unknown) {
				expect(this).toBe(ui);
				return new Promise<string>((resolve) => {
					finishSelect = resolve;
				});
			},
			confirm: async () => false,
			input: async () => {
				throw inputFailure;
			},
			editor: async () => undefined,
			custom(this: unknown) {
				expect(this).toBe(ui);
				return new Promise<{ answer: number }>((resolve) => {
					finishCustom = resolve;
				});
			},
		};
		const context = { isIdle: () => idle, ui };

		handlers.session_start?.({ type: "session_start", reason: "startup" }, context as never);
		idle = false;
		handlers.agent_start?.({}, context as never);
		await flushReports();
		const selected = ui.select();
		const custom = ui.custom();
		await flushReports();
		idle = true;
		handlers.agent_end?.({}, context as never);
		finishSelect("A");
		await expect(selected).resolves.toBe("A");
		await flushReports();
		finishCustom({ answer: 42 });
		await expect(custom).resolves.toEqual({ answer: 42 });
		await flushReports();
		await expect(ui.input()).rejects.toBe(inputFailure);
		await flushReports();

		expect(reports).toEqual([
			"idle",
			"running",
			"requires-attention",
			"idle",
			"requires-attention",
			"idle",
		]);
	});

	test("replaces one heartbeat and restores exact UI methods on repeated start and shutdown", async () => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		let heartbeatStarts = 0;
		let heartbeatStops = 0;
		const extension = createTendPiExtension(
			{
				inspect: async () => ({}),
				inspectArtifacts: async () => ([]),
				invokeContextCommand: async () => ({}),
				manageArtifact: async () => ({}),
				listContextCommands: async () => [],
				manageSession: async () => ({}),
				reportActivity: async () => ({}),
			},
			{
				activity: {
					startHeartbeat: () => {
						heartbeatStarts += 1;
						return () => {
							heartbeatStops += 1;
						};
					},
					timeoutSignal: () => new AbortController().signal,
				},
			},
		);
		extension(testPiApi(tools, handlers));
		const originalSelect = async () => "chosen";
		const ui = {
			getTheme: () => undefined,
			setTheme: () => ({ success: true }),
			select: originalSelect,
			confirm: async () => false,
			input: async () => undefined,
			editor: async () => undefined,
			custom: async () => undefined,
		};
		const context = { isIdle: () => true, ui };

		handlers.session_start?.({ type: "session_start", reason: "startup" }, context as never);
		const firstWrapper = ui.select;
		handlers.session_start?.({ type: "session_start", reason: "startup" }, context as never);
		expect(ui.select).not.toBe(firstWrapper);
		expect(ui.select).not.toBe(originalSelect);
		expect(heartbeatStarts).toBe(2);
		expect(heartbeatStops).toBe(1);
		await expect(ui.select()).resolves.toBe("chosen");
		handlers.session_shutdown?.({}, context as never);

		expect(heartbeatStops).toBe(2);
		expect(ui.select).toBe(originalSelect);
	});

	const boardTool = (): PiToolDefinition => {
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		createTendPiExtension(boardClient(), boardOn)(testPiApi(tools, handlers));
		return tools.find((tool) => tool.name === "board_update")!;
	};

	let boardManageCalls: TendArtifactCommand[] = [];
	let boardRevision: number | undefined = 5;
	let boardConflictsLeft = 0;
	let boardDocument: TendArtifactDocument | undefined;
	const boardClient = () => ({
		inspect: async () => ({}),
		inspectArtifacts: async () =>
			boardRevision === undefined
				? []
				: [
						{
							artifactId: "board",
							lifecycle: "active",
							revision: boardRevision,
							...(boardDocument === undefined ? {} : { document: boardDocument }),
						},
					],
		invokeContextCommand: async () => ({}),
		manageArtifact: async (command: TendArtifactCommand) => {
			boardManageCalls.push(command);
			if (command.action === "update" && boardConflictsLeft > 0) {
				boardConflictsLeft -= 1;
				boardRevision = command.expectedRevision + 1;
				throw new TendWireError(
					"artifact-revision-conflict",
					"The Tend artifact revision has changed.",
				);
			}
			return { artifactId: "board", revision: 99 };
		},
		listContextCommands: async () => [],
		manageSession: async () => ({}),
		reportActivity: async () => ({}),
	});

	test("board_update draws elements into a single-canvas document, stamping the agent's hand", async () => {
		boardManageCalls = [];
		boardRevision = 4;
		boardConflictsLeft = 0;
		const result = await boardTool().execute(
			"call-1",
			{
				add: [
					{ kind: "text", x: 40, y: 28, text: "getting #479 green", size: 20 },
					{ kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
					{ kind: "text", x: 70, y: 100, text: "FAIL retry.test.ts", mono: true },
				],
				label: "the retry plan",
			},
			undefined,
		);

		expect(boardManageCalls).toHaveLength(1);
		const command = boardManageCalls[0]!;
		expect(command.action).toBe("update");
		if (command.action === "archive") throw new Error("expected a document write");
		const document = command.document!;
		expect(document).toMatchObject({ version: 1, rootComponentId: "root" });
		expect(document.components.find((component) => component.id === "root")).toEqual({
			id: "root",
			type: "stack",
			children: ["surface"],
		});
		const surface = document.components.find((component) => component.id === "surface")!;
		expect(surface.type).toBe("canvas");
		expect(surface.properties).toMatchObject({
			actionId: "canvas.hand-back",
			label: "the retry plan",
		});
		// Every element the model drew wears the agent's hand unless it said
		// otherwise — provenance is data on the board, not styling.
		expect(surface.properties?.elements).toEqual([
			{ kind: "text", x: 40, y: 28, text: "getting #479 green", size: 20, author: "agent" },
			{ kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
			{ kind: "text", x: 70, y: 100, text: "FAIL retry.test.ts", mono: true, author: "agent" },
		]);
		expect(result).toMatchObject({ details: { ok: true, revision: 99, totalElements: 3 } });
	});

	test("board_update rejects an element outside the grammar before any write", async () => {
		boardManageCalls = [];
		boardRevision = 5;
		boardConflictsLeft = 0;
		const result = await boardTool().execute(
			"call-5",
			{ add: [{ kind: "scribble", points: [[1, 1], [2, 2]] }] },
			undefined,
		);
		expect(result.content[0]!.text).toContain("elements[0] is not valid canvas grammar");
		expect(result.details).toMatchObject({ ok: false });
		expect(boardManageCalls).toHaveLength(0);
	});

	test("board_update refuses erase indexes that are not on the board, writing nothing", async () => {
		boardManageCalls = [];
		boardRevision = 5;
		boardConflictsLeft = 0;
		const result = await boardTool().execute(
			"call-6",
			{ removeIndexes: [3] },
			undefined,
		);
		expect(result.content[0]!.text).toContain("are not on the board");
		expect(result.details).toMatchObject({ ok: false });
		expect(boardManageCalls).toHaveLength(0);
	});

	test("board_update merges a delta into the elements already on the board", async () => {
		boardManageCalls = [];
		boardRevision = 5;
		boardConflictsLeft = 0;
		boardDocument = {
			version: 1,
			rootComponentId: "root",
			components: [
				{ id: "root", type: "stack", children: ["surface"] },
				{
					id: "surface",
					type: "canvas",
					properties: {
						actionId: "canvas.hand-back",
						label: "kept across deltas",
						width: 640,
						height: 400,
						elements: [
							{ kind: "rect", x: 0, y: 0, w: 10, h: 10, author: "agent" },
							{ kind: "stroke", points: [[1, 1], [2, 2]], author: "user" },
						],
					},
				},
			],
			data: {},
		};
		await boardTool().execute(
			"call-7",
			{
				add: [{ kind: "text", x: 5, y: 5, text: "noted", size: 14 }],
				removeIndexes: [0],
			},
			undefined,
		);
		boardDocument = undefined;

		expect(boardManageCalls).toHaveLength(1);
		const command = boardManageCalls[0]!;
		if (command.action === "archive") throw new Error("expected a document write");
		const surface = command.document!.components.find(
			(component) => component.id === "surface",
		)!;
		// The user's stroke survives the agent's delta; the erased rect is gone;
		// the label and space carry forward without being restated.
		expect(surface.properties).toMatchObject({
			label: "kept across deltas",
			width: 640,
			height: 400,
		});
		expect(surface.properties?.elements).toEqual([
			{ kind: "stroke", points: [[1, 1], [2, 2]], author: "user" },
			{ kind: "text", x: 5, y: 5, text: "noted", size: 14, author: "agent" },
		]);
	});

	test("board_look reports what changed since the agent's last draw", async () => {
		boardManageCalls = [];
		boardRevision = 5;
		boardConflictsLeft = 0;
		boardDocument = undefined;
		const tools: PiToolDefinition[] = [];
		const handlers: PiHandlers = {};
		createTendPiExtension(boardClient(), boardOn)(testPiApi(tools, handlers));
		const draw = tools.find((tool) => tool.name === "board_update")!;
		const look = tools.find((tool) => tool.name === "board_look")!;

		await draw.execute(
			"call-8",
			{ add: [{ kind: "rect", x: 0, y: 0, w: 10, h: 10 }] },
			undefined,
		);
		// The user hands marks back: the stored board grows a stroke and keeps
		// the agent's rect.
		boardDocument = {
			version: 1,
			rootComponentId: "root",
			components: [
				{ id: "root", type: "stack", children: ["surface"] },
				{
					id: "surface",
					type: "canvas",
					properties: {
						actionId: "canvas.hand-back",
						elements: [
							{ kind: "rect", x: 0, y: 0, w: 10, h: 10, author: "agent" },
							{ kind: "stroke", points: [[3, 3], [9, 9]], author: "user" },
						],
					},
				},
			],
			data: {},
		};
		const result = await look.execute("call-9", {}, undefined);
		boardDocument = undefined;
		expect(result.details).toMatchObject({
			ok: true,
			totalElements: 2,
			addedSinceYourLastLook: [
				{ index: 1, element: { kind: "stroke", points: [[3, 3], [9, 9]], author: "user" } },
			],
			removedSinceYourLastLook: [],
		});
	});

});
