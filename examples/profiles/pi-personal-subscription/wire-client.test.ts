import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	createDefaultTendWireClient,
	createTendWireClient,
	readPrivateCapabilityFile,
	TendWireError,
} from "./wire-client";

const TEST_TOKEN = "a".repeat(43);

describe("Tend wire client", () => {
	test("inspects Tend over authenticated HTTP on the capability socket", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: { contexts: [] } }),
				};
			},
		});

		await expect(client.inspect({ cursor: "128", limit: 64 })).resolves.toEqual({ contexts: [] });
		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "GET",
				path: "/v1/agent/inspect?cursor=128&limit=64",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
				},
				body: undefined,
				signal: undefined,
			},
		]);
	});

	test("resolves and reads the capability file again for every call", async () => {
		let capabilityFilePath = "/run/tend/first.json";
		const reads: string[] = [];
		const authorizations: string[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => capabilityFilePath,
			readCapabilityFile: async (path) => {
				reads.push(path);
				return JSON.stringify({
					version: 1,
					socketPath: "/run/tend/agent.sock",
					token: path.includes("first") ? "a".repeat(43) : "b".repeat(43),
				});
			},
			request: async (request) => {
				authorizations.push(request.headers.authorization);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: {} }),
				};
			},
		});

		await client.inspect();
		capabilityFilePath = "/run/tend/second.json";
		await client.inspect();

		expect(reads).toEqual(["/run/tend/first.json", "/run/tend/second.json"]);
		expect(authorizations).toEqual([
			`Bearer ${"a".repeat(43)}`,
			`Bearer ${"b".repeat(43)}`,
		]);
	});

	test("invokes a generic context command without harness-specific concepts", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: { accepted: true } }),
				};
			},
		});

		await expect(
			client.invokeContextCommand(
				{ contextId: "planning/team", commandId: "set status", input: { state: "idle" }, invocationId: "tool-call-1" },
			),
		).resolves.toEqual({ accepted: true });
		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "POST",
				path: "/v1/agent/contexts/planning%2Fteam/commands/set%20status",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ input: { state: "idle" }, invocationId: "tool-call-1" }),
				signal: undefined,
			},
		]);
	});

	test("discovers a context's commands over the same authenticated capability", async () => {
		const requests: unknown[] = [];
		const descriptors = [
			{
				id: "update_progress",
				description: "Record how far along the work is.",
				inputSchema: { type: "object", properties: { done: { type: "number" } } },
			},
		];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: descriptors }),
				};
			},
		});

		await expect(client.listContextCommands("planning/team")).resolves.toEqual(descriptors);
		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "GET",
				path: "/v1/agent/contexts/planning%2Fteam/commands",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
				},
				body: undefined,
				signal: undefined,
			},
		]);
		expect(JSON.stringify(requests)).not.toContain("callerSessionId");
	});

	test("surfaces an unavailable context when discovery names a context that is not the caller's", async () => {
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async () => ({
				status: 400,
				body: JSON.stringify({
					protocolVersion: 1,
					ok: false,
					error: { code: "context-unavailable", message: "The context is unavailable." },
				}),
			}),
		});

		try {
			await client.listContextCommands("reviewers");
			throw new Error("expected discovery to fail");
		} catch (error) {
			expect(error).toBeInstanceOf(TendWireError);
			expect((error as TendWireError).code).toBe("context-unavailable");
		}
	});

	test("manages one exact session through one authenticated request without adding caller identity", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({
						protocolVersion: 1,
						ok: true,
						result: { id: "session-2", contextId: "reviewers" },
					}),
				};
			},
		});

		await expect(
			client.manageSession({
				action: "transfer",
				targetSessionId: "session-2",
				toContextId: "reviewers",
			}),
		).resolves.toEqual({ id: "session-2", contextId: "reviewers" });
		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "POST",
				path: "/v1/agent/sessions/manage",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					action: "transfer",
					targetSessionId: "session-2",
					toContextId: "reviewers",
				}),
				signal: undefined,
			},
		]);
		expect(JSON.stringify(requests)).not.toContain("callerSessionId");
	});

	test("sends a display-name change through the authenticated generic session seam", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({
						protocolVersion: 1,
						ok: true,
						result: { id: "session-2", displayName: "Review metadata" },
					}),
				};
			},
		});

		await client.manageSession({
			action: "set-display-name",
			targetSessionId: "session-2",
			displayName: "Review metadata",
		});

		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "POST",
				path: "/v1/agent/sessions/manage",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({
					action: "set-display-name",
					targetSessionId: "session-2",
					displayName: "Review metadata",
				}),
				signal: undefined,
			},
		]);
	});

	test("authors only the authenticated caller's bounded status line", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: {} }),
				};
			},
		});

		await client.manageSession({
			action: "set-status",
			status: "Implementing the authenticated status tracer",
		});

		expect(requests).toMatchObject([{
			path: "/v1/agent/sessions/manage",
			body: JSON.stringify({
				action: "set-status",
				status: "Implementing the authenticated status tracer",
			}),
		}]);
		expect(JSON.stringify(requests)).not.toContain("sessionId");
	});

	test("renders and inspects only the authenticated session's artifact namespace", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({
						protocolVersion: 1,
						ok: true,
						result: { artifactId: "plan", sessionId: "agent-1", revision: 1 },
					}),
				};
			},
		});
		const command = {
			action: "create" as const,
			artifactId: "plan",
			title: "Implementation plan",
			document: {
				version: 1 as const,
				rootComponentId: "root",
				components: [{ id: "root", type: "prose", properties: { text: "Plan" } }],
				data: {},
			},
		};

		await client.manageArtifact(command);
		await client.inspectArtifacts();

		expect(requests.map((request) => ({
			method: (request as { method: string }).method,
			path: (request as { path: string }).path,
			body: (request as { body: string | undefined }).body,
		}))).toEqual([
			{
				method: "POST",
				path: "/v1/agent/artifacts",
				body: JSON.stringify(command),
			},
			{
				method: "GET",
				path: "/v1/agent/artifacts",
				body: undefined,
			},
		]);
		expect(JSON.stringify(requests)).not.toContain("callerSessionId");
		expect(JSON.stringify(requests)).not.toContain("sessionId\":\"agent-1");
	});

	test("reports only the authenticated caller's derived activity", async () => {
		const requests: unknown[] = [];
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async (request) => {
				requests.push(request);
				return {
					status: 200,
					body: JSON.stringify({ protocolVersion: 1, ok: true, result: {} }),
				};
			},
		});
		const signal = AbortSignal.timeout(100);

		await expect(client.reportActivity("requires-attention", signal)).resolves.toEqual({});
		expect(requests).toEqual([
			{
				socketPath: "/run/tend/agent.sock",
				method: "POST",
				path: "/v1/agent/activity",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${TEST_TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ activity: "requires-attention" }),
				signal,
			},
		]);
		expect(JSON.stringify(requests)).not.toContain("sessionId");
	});

	test("does not retry or expose capability data when the socket request fails", async () => {
		let attempts = 0;
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/private/socket", token: "d".repeat(43) }),
			request: async () => {
				attempts += 1;
				throw new Error("connect /private/socket using do-not-print");
			},
		});

		await expect(client.inspect()).rejects.toThrow("Tend agent bridge request failed");
		expect(attempts).toBe(1);
		try {
			await client.inspect();
		} catch (error) {
			expect(String(error)).not.toContain("d".repeat(43));
			expect(String(error)).not.toContain("/private/socket");
		}
	});

	test("preserves only Tend's fixed safe structured failure", async () => {
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async () => ({
				status: 400,
				body: JSON.stringify({
					protocolVersion: 1,
					ok: false,
					error: {
						code: "context-command-input-invalid",
						message: "The context command input is invalid.",
					},
				}),
			}),
		});

		try {
			await client.inspect();
			throw new Error("expected the bridge request to fail");
		} catch (error) {
			expect(error).toBeInstanceOf(TendWireError);
			expect((error as TendWireError).code).toBe("context-command-input-invalid");
			expect((error as TendWireError).message).toBe(
				"The context command input is invalid.",
			);
		}
	});

	test("preserves the fixed safe unavailable-target failure for agent decisions", async () => {
		const client = createTendWireClient({
			getCapabilityFilePath: () => "/run/tend/capability.json",
			readCapabilityFile: async () =>
				JSON.stringify({ version: 1, socketPath: "/run/tend/agent.sock", token: TEST_TOKEN }),
			request: async () => ({
				status: 400,
				body: JSON.stringify({
					protocolVersion: 1,
					ok: false,
					error: {
						code: "session-unavailable",
						message: "The Tend session is unavailable.",
					},
				}),
			}),
		});

		try {
			await client.manageSession({
				action: "archive",
				targetSessionId: "missing-session",
			});
			throw new Error("expected management to fail");
		} catch (error) {
			expect(error).toBeInstanceOf(TendWireError);
			expect((error as TendWireError).code).toBe("session-unavailable");
			expect((error as TendWireError).message).toBe(
				"The Tend session is unavailable.",
			);
		}
	});

	test("the default transport uses TEND_AGENT_CAPABILITY_FILE and Unix-socket HTTP", async () => {
		const root = await mkdtemp("/tmp/tw-");
		await chmod(root, 0o700);
		const socketPath = join(root, "agent.sock");
		const capabilityPath = join(root, "capability.json");
		const server = createServer((request, response) => {
			expect(request.url).toBe("/v1/agent/inspect");
			expect(request.headers.authorization).toBe(`Bearer ${TEST_TOKEN}`);
			response.writeHead(200, { "content-type": "application/json" });
			response.end(
				JSON.stringify({
					protocolVersion: 1,
					ok: true,
					result: { alive: true, payload: "x".repeat(70_000) },
				}),
			);
		});

		await writeFile(
			capabilityPath,
			JSON.stringify({ version: 1, socketPath, token: TEST_TOKEN }),
			{ mode: 0o600 },
		);
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(socketPath, resolve);
		});

		try {
			const client = createDefaultTendWireClient({
				TEND_AGENT_CAPABILITY_FILE: capabilityPath,
			});
			const result = (await client.inspect()) as { alive: boolean; payload: string };
			expect(result.alive).toBe(true);
			expect(result.payload).toHaveLength(70_000);
		} finally {
			await new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			);
			await rm(root, { recursive: true, force: true });
		}
	});

	test("the default reader rejects a publicly readable capability before any request", async () => {
		const root = await mkdtemp(join(tmpdir(), "tend-public-capability-"));
		await chmod(root, 0o700);
		const capabilityPath = join(root, "capability.json");
		await writeFile(
			capabilityPath,
			JSON.stringify({ version: 1, socketPath: join(root, "agent.sock"), token: TEST_TOKEN }),
			{ mode: 0o644 },
		);
		try {
			await expect(readPrivateCapabilityFile(capabilityPath)).rejects.toBeInstanceOf(
				TendWireError,
			);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
