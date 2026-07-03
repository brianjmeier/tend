// tend-session-name.mjs
//
// `tend_session_suggest_name` — a tiny, free, LOCAL session-name generator.
// Port of src-tauri/src/tend_name.rs. Given some context (a PR title and/or a
// branch and/or a prompt), it asks the local ollama gemma model for a short,
// descriptive kebab-case session name.
//
// NOTE: app/session-names.js is a DIFFERENT module owned by another agent — this
// is the faithful port of the Rust command's logic (an ollama chat-completions
// call), not that module. The two overlap only in intent (naming sessions).
//
// The model call is OpenAI-compatible (`POST /v1/chat/completions`) against the
// ollama endpoint (127.0.0.1:11434, model "gemma4:latest"). To mirror the Rust
// crate's hand-rolled `std::net::TcpStream` client (bounded connect/read
// timeouts, small max_tokens, bounded response body), the HTTP POST here is a
// direct `node:net` socket with the same bounds — so a stalled or down model
// degrades quickly instead of hanging.

import net from "node:net";

const DEFAULT_OLLAMA_HOST = "127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = "gemma4:latest";
// Keep the call bounded so a slow/absent model never blocks session creation.
const CONNECT_TIMEOUT_MS = 1500;
const IO_TIMEOUT_MS = 8000;
// A session name is a handful of tokens — no need to let the model ramble.
const MAX_TOKENS = 24;
// Guard against a runaway response body.
const MAX_RESPONSE_BYTES = 64 * 1024;

const SYSTEM_PROMPT =
	"You name coding sessions. Return ONLY a short, descriptive session name of at most 4 words in kebab-case (lowercase words joined by hyphens). No quotes, no punctuation, no prose, no explanation.";

class NameError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "NameError";
		this.code = code;
	}
}

/**
 * Entry point. Builds the model request from the supplied context, performs the
 * (local) HTTP call, and returns `{ name: "<kebab-name>" }`. Port of Rust
 * `suggest_session_name`. `env` is injectable for tests.
 */
export async function suggestSessionName(request = {}, env = process.env) {
	const context = nameContext(request);
	const body = chatRequestBody(context, env);
	const host = trimmedEnv(env, "PI_TEND_OLLAMA_HOST") ?? DEFAULT_OLLAMA_HOST;
	const raw = await postChatCompletions(host, body);
	const name = parseSessionName(raw);
	return { name };
}

/**
 * The user-visible context. At least one field must be present, otherwise there
 * is nothing to name. Port of Rust `name_context`. Returns { prTitle, branch,
 * prompt } (each string|null).
 */
export function nameContext(request) {
	const context = isPlainObject(request?.context) ? request.context : request;
	const prTitle = trimmedField(context, "prTitle");
	const branch = trimmedField(context, "branch");
	const prompt = trimmedField(context, "prompt");
	if (prTitle == null && branch == null && prompt == null) {
		throw new NameError("INVALID_REQUEST", "context must include at least one of prTitle, branch, or prompt");
	}
	return { prTitle, branch, prompt };
}

function trimmedField(value, field) {
	const raw = value?.[field];
	if (typeof raw !== "string") return null;
	const trimmed = raw.trim();
	return trimmed ? trimmed : null;
}

/**
 * Build the OpenAI-compatible chat-completions request body. Port of Rust
 * `chat_request_body`.
 */
export function chatRequestBody(context, env = process.env) {
	const lines = [];
	if (context.prTitle) lines.push(`PR title: ${context.prTitle}`);
	if (context.branch) lines.push(`Branch: ${context.branch}`);
	if (context.prompt) lines.push(`Task: ${context.prompt}`);
	const user = lines.join("\n");
	const model = trimmedEnv(env, "PI_TEND_OLLAMA_MODEL") ?? DEFAULT_OLLAMA_MODEL;
	return {
		model,
		stream: false,
		max_tokens: MAX_TOKENS,
		temperature: 0.2,
		messages: [
			{ role: "system", content: SYSTEM_PROMPT },
			{ role: "user", content: user },
		],
	};
}

/**
 * Minimal HTTP/1.1 POST to the local ollama OpenAI-compatible endpoint. Returns
 * the raw response body (JSON text). Bounded by connect/read timeouts. Port of
 * Rust `post_chat_completions` (node:net mirror of the TcpStream client).
 */
function postChatCompletions(host, body) {
	const { hostname, port } = splitHostPort(host);
	const payload = Buffer.from(safeStringify(body), "utf8");
	const request = Buffer.concat([
		Buffer.from(
			[
				"POST /v1/chat/completions HTTP/1.1",
				`Host: ${host}`,
				"Content-Type: application/json",
				"Authorization: Bearer ollama",
				"Accept: application/json",
				"Connection: close",
				`Content-Length: ${payload.length}`,
				"",
				"",
			].join("\r\n"),
			"utf8",
		),
		payload,
	]);

	return new Promise((resolve, reject) => {
		const chunks = [];
		let total = 0;
		let settled = false;
		const socket = new net.Socket();

		const finish = (fn, arg) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			fn(arg);
		};

		// connect timeout: fire before the socket is writable.
		const connectTimer = setTimeout(() => {
			finish(reject, new NameError("NAME_MODEL_UNREACHABLE", `could not reach local model at ${host}: connect timeout`));
		}, CONNECT_TIMEOUT_MS);

		socket.on("connect", () => {
			clearTimeout(connectTimer);
			// Read timeout after connect: a hung model surfaces NAME_MODEL_TIMEOUT.
			socket.setTimeout(IO_TIMEOUT_MS);
			socket.write(request);
		});

		socket.on("timeout", () => {
			finish(reject, new NameError("NAME_MODEL_TIMEOUT", "read failed: timed out"));
		});

		socket.on("data", (chunk) => {
			chunks.push(chunk);
			total += chunk.length;
			if (total > MAX_RESPONSE_BYTES) {
				// Stop reading once the body exceeds the guard (Rust breaks the loop).
				completeRead();
			}
		});

		socket.on("end", completeRead);
		socket.on("close", completeRead);

		socket.on("error", (error) => {
			clearTimeout(connectTimer);
			finish(reject, new NameError("NAME_MODEL_UNREACHABLE", `could not reach local model at ${host}: ${error.message}`));
		});

		function completeRead() {
			if (settled) return;
			settled = true;
			clearTimeout(connectTimer);
			socket.destroy();
			const text = Buffer.concat(chunks).toString("utf8");
			try {
				const { status, body: responseBody } = splitHttpResponse(text);
				if (!(status >= 200 && status < 300)) {
					reject(new NameError("NAME_MODEL_FAILED", `local model returned HTTP ${status}`));
					return;
				}
				resolve(responseBody);
			} catch (error) {
				reject(error);
			}
		}

		socket.connect(port, hostname);
	});
}

function splitHostPort(host) {
	const idx = host.lastIndexOf(":");
	if (idx === -1) {
		return { hostname: host, port: 80 };
	}
	const hostname = host.slice(0, idx);
	const port = Number.parseInt(host.slice(idx + 1), 10);
	return { hostname: hostname || "127.0.0.1", port: Number.isInteger(port) ? port : 80 };
}

function safeStringify(body) {
	try {
		return JSON.stringify(body);
	} catch (error) {
		throw new NameError("NAME_REQUEST_INVALID", String(error?.message ?? error));
	}
}

/**
 * Split an HTTP/1.1 response into { status, body }. Port of Rust
 * `split_http_response`.
 */
export function splitHttpResponse(text) {
	const sep = text.indexOf("\r\n\r\n");
	const head = sep === -1 ? text : text.slice(0, sep);
	const body = sep === -1 ? "" : text.slice(sep + 4);
	const statusLine = head.split(/\r?\n/)[0] ?? "";
	const parts = statusLine.split(/\s+/).filter((part) => part.length > 0);
	const status = Number.parseInt(parts[1], 10);
	if (!Number.isInteger(status)) {
		throw new NameError("NAME_MODEL_FAILED", "could not parse model HTTP status");
	}
	return { status, body };
}

/**
 * Parse the OpenAI-compatible response body and sanitize the model's answer into
 * a single kebab-case session name. Port of Rust `parse_session_name`.
 */
export function parseSessionName(raw) {
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new NameError("NAME_MODEL_INVALID", `model response was not JSON: ${error?.message ?? error}`);
	}
	const choices = Array.isArray(parsed?.choices) ? parsed.choices : null;
	const content =
		(choices && typeof choices[0]?.message?.content === "string" ? choices[0].message.content : "") || "";
	const name = sanitizeName(content);
	if (name.length === 0) {
		throw new NameError("NAME_MODEL_EMPTY", "model did not return a usable name");
	}
	return name;
}

/**
 * Reduce arbitrary model text to a clean kebab-case slug of at most 4 words.
 * Port of Rust `sanitize_name`.
 */
export function sanitizeName(content) {
	// Take the first non-empty line — models sometimes add a trailing explanation.
	let line = "";
	for (const candidate of content.split("\n")) {
		const trimmed = candidate.trim();
		if (trimmed) {
			line = trimmed;
			break;
		}
	}
	const words = [];
	let current = "";
	for (const ch of line) {
		if (/[a-zA-Z0-9]/.test(ch)) {
			current += ch.toLowerCase();
		} else if (current.length > 0) {
			words.push(current);
			current = "";
		}
	}
	if (current.length > 0) {
		words.push(current);
	}
	return words.slice(0, 4).join("-");
}

function trimmedEnv(env, key) {
	const raw = typeof env?.[key] === "string" ? env[key].trim() : "";
	return raw ? raw : null;
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
