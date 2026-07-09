// Ports the #[cfg(test)] spec of src-tauri/src/tend_name.rs: context validation,
// the labeled user message + bounded request body, HTTP status splitting, and
// the answer-sanitizing parser. The end-to-end suggestSessionName path is
// exercised against an in-process fake socket (via a PI_TEND_OLLAMA_HOST
// override), so no test reaches a real model or opens a listening port.

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import net from "node:net";
import test from "node:test";

import {
	chatRequestBody,
	nameContext,
	parseSessionName,
	sanitizeName,
	splitHttpResponse,
	suggestSessionName,
} from "../src/tend-session-name.mjs";

const DEFAULT_OLLAMA_MODEL = "gemma4:latest";
const SYSTEM_PROMPT =
	"You name coding sessions. Return ONLY a short, descriptive session name of at most 4 words in kebab-case (lowercase words joined by hyphens). No quotes, no punctuation, no prose, no explanation.";

// ---------------------------------------------------------------------------
// name_context
// ---------------------------------------------------------------------------

test("requires at least one context field", () => {
	assert.throws(
		() => nameContext({ context: {} }),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});

test("accepts context at the request root or nested", () => {
	assert.equal(nameContext({ context: { branch: "fix/rls" } }).branch, "fix/rls");
	assert.equal(nameContext({ prompt: "review the auth flow" }).prompt, "review the auth flow");
});

test("ignores blank context fields", () => {
	assert.throws(
		() => nameContext({ context: { branch: "   ", prompt: "" } }),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});

// ---------------------------------------------------------------------------
// chat_request_body
// ---------------------------------------------------------------------------

test("builds a labeled user message and bounded request", () => {
	const context = nameContext({ context: { prTitle: "Fix RLS bypass", branch: "fix/rls", prompt: "review this" } });
	const body = chatRequestBody(context, {});

	assert.equal(body.model, DEFAULT_OLLAMA_MODEL);
	assert.equal(body.stream, false);
	assert.equal(body.max_tokens, 24);

	assert.equal(body.messages.length, 2);
	assert.equal(body.messages[0].role, "system");
	assert.equal(body.messages[0].content, SYSTEM_PROMPT);
	assert.equal(body.messages[1].role, "user");
	const user = body.messages[1].content;
	assert.ok(user.includes("PR title: Fix RLS bypass"));
	assert.ok(user.includes("Branch: fix/rls"));
	assert.ok(user.includes("Task: review this"));
});

test("user message only includes supplied fields", () => {
	const context = nameContext({ context: { branch: "feat/widget" } });
	const body = chatRequestBody(context, {});
	assert.equal(body.messages[1].content, "Branch: feat/widget");
});

// ---------------------------------------------------------------------------
// parse_session_name / sanitize_name
// ---------------------------------------------------------------------------

test("parses a kebab name from a chat completion", () => {
	const raw = JSON.stringify({ choices: [{ message: { role: "assistant", content: "rls-policy-review\n" } }] });
	assert.equal(parseSessionName(raw), "rls-policy-review");
});

test("sanitizes quotes, prose, and extra words", () => {
	assert.equal(sanitizeName('"Fix The Auth Bug Now Please"\nThis names the work.'), "fix-the-auth-bug");
});

test("sanitizes underscores and slashes into hyphens", () => {
	assert.equal(sanitizeName("feat/new_widget"), "feat-new-widget");
});

test("empty model content is an error", () => {
	const raw = JSON.stringify({ choices: [{ message: { content: "   " } }] });
	assert.throws(
		() => parseSessionName(raw),
		(error) => {
			assert.equal(error.code, "NAME_MODEL_EMPTY");
			return true;
		},
	);
});

test("non-json model body is an error", () => {
	assert.throws(
		() => parseSessionName("<html>down</html>"),
		(error) => {
			assert.equal(error.code, "NAME_MODEL_INVALID");
			return true;
		},
	);
});

// ---------------------------------------------------------------------------
// split_http_response
// ---------------------------------------------------------------------------

test("splits http status and body", () => {
	const { status, body } = splitHttpResponse(
		'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"ok":true}',
	);
	assert.equal(status, 200);
	assert.equal(body, '{"ok":true}');
});

test("flags a non-2xx http status", () => {
	const { status } = splitHttpResponse("HTTP/1.1 500 Internal Server Error\r\n\r\noops");
	assert.ok(!(status >= 200 && status < 300));
});

// ---------------------------------------------------------------------------
// suggestSessionName against a local fake ollama socket
// ---------------------------------------------------------------------------

async function withFakeOllamaSocket(handler, run) {
	const OriginalSocket = net.Socket;
	const requests = [];

	class FakeSocket extends EventEmitter {
		#received = "";

		connect() {
			queueMicrotask(() => this.emit("connect"));
			return this;
		}

		destroy() {}

		setTimeout() {}

		write(chunk) {
			this.#received += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
			if (this.#received.includes("\r\n\r\n")) {
				requests.push(this.#received);
				const { status, body } = handler(this.#received);
				const payload = Buffer.from(body, "utf8");
				const responseHead = Buffer.from(
					`HTTP/1.1 ${status} X\r\nContent-Type: application/json\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`,
					"utf8",
				);
				queueMicrotask(() => {
					this.emit("data", responseHead);
					this.emit("data", payload);
					this.emit("end");
				});
			}
			return true;
		}
	}

	net.Socket = FakeSocket;
	try {
		return await run({ host: "127.0.0.1:11434", requests });
	} finally {
		net.Socket = OriginalSocket;
	}
}

test("suggestSessionName returns the sanitized name from a local model response", async () => {
	await withFakeOllamaSocket(
		() => ({
			status: 200,
			body: JSON.stringify({ choices: [{ message: { content: "RLS Policy Review\n" } }] }),
		}),
		async ({ host, requests }) => {
			const result = await suggestSessionName({ context: { branch: "fix/rls" } }, { PI_TEND_OLLAMA_HOST: host });
			assert.equal(result.name, "rls-policy-review");
			assert.match(requests[0], /POST \/v1\/chat\/completions HTTP\/1\.1/);
		},
	);
});

test("suggestSessionName surfaces a non-2xx model status as NAME_MODEL_FAILED", async () => {
	await withFakeOllamaSocket(
		() => ({ status: 500, body: "boom" }),
		async ({ host }) => {
			await assert.rejects(
				() => suggestSessionName({ context: { branch: "fix/rls" } }, { PI_TEND_OLLAMA_HOST: host }),
				(error) => {
					assert.equal(error.code, "NAME_MODEL_FAILED");
					return true;
				},
			);
		},
	);
});

test("suggestSessionName surfaces an unreachable host quickly", async () => {
	// Port 1 on localhost is not listening; connect fails fast (ECONNREFUSED).
	await assert.rejects(
		() => suggestSessionName({ context: { branch: "fix/rls" } }, { PI_TEND_OLLAMA_HOST: "127.0.0.1:1" }),
		(error) => {
			assert.equal(error.code, "NAME_MODEL_UNREACHABLE");
			return true;
		},
	);
});
