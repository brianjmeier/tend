import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { LITELLM_MODEL_DISCOVERY_SOURCE } from "./litellm-model-discovery";

const load = async (): Promise<(pi: { on(event: string, handler: (...args: any[]) => unknown): void; registerProvider(id: string, config: { models: unknown[] }): void }) => void> =>
	(await import(`data:text/javascript;base64,${Buffer.from(LITELLM_MODEL_DISCOVERY_SOURCE).toString("base64")}`)).default;

test("the authored Pi extension adds a new LiteLLM route with price and leaves configured routes intact", async () => {
	const requests: string[] = [];
	let fireworksAvailable = true;
	const originalFetch = globalThis.fetch;
	globalThis.fetch = (async (input, init) => {
		const request = new Request(input, init);
		requests.push(new URL(request.url).pathname);
		if (request.headers.get("authorization") !== "Bearer fixture-key") return new Response("unauthorized", { status: 401 });
		if (new URL(request.url).pathname === "/v1/models") return Response.json({ data: [
			...(fireworksAvailable ? [{ id: "fireworks/global/deepseek-v4-1-flash" }] : []), { id: "openai/us/gpt-5.6-sol" }, { id: "openai/us/gpt-6-sol" },
		] });
		if (new URL(request.url).pathname === "/v1/model/info") return Response.json({ data: [
			...(fireworksAvailable ? [{ model_name: "fireworks/global/deepseek-v4-1-flash", model_info: { input_cost_per_token: 0.00000023, output_cost_per_token: 0.0000007 } }] : []),
			{ model_name: "openai/us/gpt-5.6-sol", model_info: {} },
			{ model_name: "openai/us/gpt-6-sol", model_info: { input_cost_per_token: 0.0000022, output_cost_per_token: 0.000011, max_input_tokens: 1050000, max_output_tokens: 128000, supports_reasoning: true, supports_vision: true } },
		] });
		return new Response("missing", { status: 404 });
	}) as typeof fetch;
	try {
		const baseUrl = "https://litellm.example/v1";
		const staticModels = [
			{ provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "Fireworks DeepSeek", baseUrl, api: "openai-completions", reasoning: true, input: ["text"], contextWindow: 128000, maxTokens: 8192, cost: { input: 0.22, output: 0.66, cacheRead: 0.007, cacheWrite: 0 }, compat: { supportsReasoningEffort: true } },
			{ provider: "litellm", id: "openai/us/gpt-5.6-sol", name: "Sol", baseUrl, api: "openai-completions", reasoning: true, input: ["text", "image"], contextWindow: 256000, maxTokens: 32000, cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 }, thinkingLevelMap: { high: "high" } },
		];
		let models = staticModels as unknown[];
		let registered = 0;
		const handlers = new Map<string, (...args: any[]) => unknown>();
		(await load())({ on: (event, handler) => { handlers.set(event, handler) }, registerProvider: (id, config) => { expect(id).toBe("litellm"); registered += 1; models = config.models } });
		const ctx = { modelRegistry: { getAvailable: () => models, getApiKeyForProvider: async () => "fixture-key" } };
		await handlers.get("session_start")?.({}, ctx);
		expect(registered).toBe(1);
		expect(requests.sort()).toEqual(["/v1/model/info", "/v1/models"]);
		expect(models).toHaveLength(3);
		expect(models[0]).toMatchObject({ ...staticModels[0], cost: { input: 0.23, output: 0.7, cacheRead: 0.007, cacheWrite: 0 } });
		expect(models[1]).toEqual(staticModels[1]);
		expect(models[2]).toMatchObject({ id: "openai/us/gpt-6-sol", provider: "litellm", cost: { input: 2.2, output: 11 }, contextWindow: 1050000, maxTokens: 128000, reasoning: true, input: ["text", "image"], thinkingLevelMap: { high: "high" } });
		handlers.get("session_shutdown")?.();
		fireworksAvailable = false;
		await handlers.get("session_start")?.({}, ctx);
		expect(registered).toBe(2);
		expect(models.map((model: any) => model.id)).toEqual(["openai/us/gpt-5.6-sol", "openai/us/gpt-6-sol"]);
		handlers.get("session_shutdown")?.();
	} finally { globalThis.fetch = originalFetch; }
});

test("an incomplete metadata response keeps Pi's prior catalog; a new chat upstream uses a safe existing proxy template", async () => {
	const originalFetch = globalThis.fetch;
	let complete = false;
	globalThis.fetch = (async (input) => {
		const path = new URL(input instanceof Request ? input.url : input).pathname;
		return Response.json(path === "/v1/models"
			? { data: [{ id: "openai/us/existing" }, { id: "newvendor/us/new-model" }] }
			: { data: [{ model_name: "openai/us/existing", model_info: {} }, ...(complete ? [{ model_name: "newvendor/us/new-model", model_info: { mode: "chat", input_cost_per_token: 0.000001, output_cost_per_token: 0.000002 } }] : [])] });
	}) as typeof fetch;
	try {
		const model = { provider: "litellm", id: "openai/us/existing", name: "Existing", baseUrl: "https://litellm.example/v1", api: "openai-completions", reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 4096, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } };
		let models: unknown[] = [model];
		let registrations = 0;
		const handlers = new Map<string, (...args: any[]) => unknown>();
		(await load())({ on: (event, handler) => { handlers.set(event, handler) }, registerProvider: (_id, config) => { registrations++; models = config.models } });
		const ctx = { modelRegistry: { getAvailable: () => models, getApiKeyForProvider: async () => "fixture-key" } };
		await handlers.get("session_start")?.({}, ctx);
		expect(registrations).toBe(0);
		expect(models).toEqual([model]);
		handlers.get("session_shutdown")?.();
		complete = true;
		await handlers.get("session_start")?.({}, ctx);
		expect(registrations).toBe(1);
		expect(models).toContainEqual(expect.objectContaining({ id: "newvendor/us/new-model", api: "openai-completions", baseUrl: model.baseUrl, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }));
		handlers.get("session_shutdown")?.();
	} finally { globalThis.fetch = originalFetch; }
});

test("a late aborted catalog read cannot block a new session or leave its polling timer", async () => {
	const originalFetch = globalThis.fetch;
	const originalSetInterval = globalThis.setInterval;
	const originalClearInterval = globalThis.clearInterval;
	const blocked: { path: string; resolve: (response: Response) => void }[] = [];
	const timers = new Set<object>();
	let block = true;
	const response = (path: string) => Response.json(path === "/v1/models"
		? { data: [{ id: "openai/us/existing" }, { id: "openai/us/new" }] }
		: { data: [{ model_name: "openai/us/existing", model_info: {} }, { model_name: "openai/us/new", model_info: { mode: "chat", input_cost_per_token: 0.000001, output_cost_per_token: 0.000002 } }] });
	globalThis.fetch = ((input: URL | RequestInfo) => {
		const path = new URL(input instanceof Request ? input.url : input).pathname;
		return block ? new Promise<Response>(resolve => { blocked.push({ path, resolve }); }) : Promise.resolve(response(path));
	}) as typeof fetch;
	globalThis.setInterval = ((_run: () => void) => {
		const timer = { unref() {} };
		timers.add(timer);
		return timer;
	}) as typeof setInterval;
	globalThis.clearInterval = ((timer: object) => { timers.delete(timer); }) as typeof clearInterval;
	try {
		const model = { provider: "litellm", id: "openai/us/existing", name: "Existing", baseUrl: "https://litellm.example/v1", api: "openai-completions", reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 4096, cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } };
		let models: unknown[] = [model];
		let registrations = 0;
		const handlers = new Map<string, (...args: any[]) => unknown>();
		(await load())({ on: (event, handler) => { handlers.set(event, handler) }, registerProvider: (_id, config) => { registrations++; models = config.models } });
		const ctx = { modelRegistry: { getAvailable: () => models, getApiKeyForProvider: async () => "fixture-key" } };
		const first = handlers.get("session_start")?.({}, ctx) as Promise<void>;
		for (let index = 0; index < 20 && blocked.length < 2; index++) await Promise.resolve();
		expect(blocked).toHaveLength(2);
		handlers.get("session_shutdown")?.();
		block = false;
		await handlers.get("session_start")?.({}, ctx);
		expect(registrations).toBe(1);
		expect(models).toContainEqual(expect.objectContaining({ id: "openai/us/new" }));
		expect(timers.size).toBe(1);
		for (const pending of blocked) pending.resolve(response(pending.path));
		await first;
		expect(registrations).toBe(1);
		expect(timers.size).toBe(1);
		handlers.get("session_shutdown")?.();
		expect(timers.size).toBe(0);
	} finally {
		globalThis.fetch = originalFetch;
		globalThis.setInterval = originalSetInterval;
		globalThis.clearInterval = originalClearInterval;
	}
});

test.skipIf(!existsSync("/usr/local/bin/pi"))("real Pi RPC accepts a route discovered by the authored extension without an inference call", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-litellm-pi-"));
	const pi = "/usr/local/bin/pi";
	const id = "openai/us/gpt-6-sol";
	try {
		await writeFile(join(directory, "models.json"), JSON.stringify({ providers: { litellm: {
			baseUrl: "https://litellm.example/v1", api: "openai-completions", apiKey: "fixture-key",
			models: [{ id: "openai/us/gpt-5.6-sol", name: "Sol", reasoning: true, input: ["text", "image"], contextWindow: 256000, maxTokens: 32000, cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 } }],
		} } }));
		const fixture = `globalThis.fetch = async (input, init) => {
		  const path = new URL(input).pathname;
		  if (init?.headers?.Authorization !== "Bearer fixture-key") return new Response("unauthorized", { status: 401 });
		  return Response.json(path === "/v1/models"
		    ? { data: [{ id: "openai/us/gpt-5.6-sol" }, { id: "${id}" }] }
		    : { data: [{ model_name: "openai/us/gpt-5.6-sol", model_info: {} }, { model_name: "${id}", model_info: { input_cost_per_token: 0.0000022, output_cost_per_token: 0.000011, max_input_tokens: 1050000, max_output_tokens: 128000, supports_reasoning: true, supports_vision: true } }] });
		};\n${LITELLM_MODEL_DISCOVERY_SOURCE}`;
		const extensionPath = join(directory, "models-extension.js");
		await writeFile(extensionPath, fixture);
		const child = spawn(pi, ["--mode", "rpc", "--no-extensions", "--no-skills", "--no-context-files", "--no-approve", "--extension", extensionPath, "--session", join(directory, "session.jsonl")], {
			cwd: directory, env: { HOME: directory, PATH: process.env.PATH ?? "/usr/bin:/bin", PI_CODING_AGENT_DIR: directory }, stdio: ["pipe", "pipe", "pipe"],
		});
		try {
			const responses: unknown[] = [];
			let reads = 0;
			const askModels = () => child.stdin!.write(JSON.stringify({ id: `models-${++reads}`, type: "get_available_models" }) + "\n");
			const done = new Promise<void>((resolve, reject) => {
				const timeout = setTimeout(() => reject(new Error("Pi RPC did not answer model reads")), 20_000);
				createInterface({ input: child.stdout! }).on("line", line => {
					try {
						const value = JSON.parse(line);
						if (value.type !== "response") return;
						responses.push(value);
						if (value.command === "get_available_models") {
							if (value.data?.models?.some((model: { id?: string }) => model.id === id)) child.stdin!.write(JSON.stringify({ id: "set", type: "set_model", provider: "litellm", modelId: id }) + "\n");
							else if (reads < 20) setTimeout(askModels, 200);
							else { clearTimeout(timeout); reject(new Error("Pi did not publish the discovered route")); }
						}
						if (value.id === "set") { clearTimeout(timeout); resolve(); }
					} catch { /* Pi may also write non-RPC startup output. */ }
				});
				child.on("exit", () => { clearTimeout(timeout); reject(new Error("Pi RPC exited before answering model reads")); });
			});
			askModels();
			await done;
			expect(responses).toContainEqual(expect.objectContaining({ id: "set", command: "set_model", success: true }));
			expect(responses).toContainEqual(expect.objectContaining({ command: "get_available_models", success: true, data: expect.objectContaining({ models: expect.arrayContaining([expect.objectContaining({ id, provider: "litellm", cost: expect.objectContaining({ input: 2.2, output: 11 }) })]) }) }));
		} finally { child.kill("SIGTERM"); }
	} finally { await rm(directory, { recursive: true, force: true }); }
});
