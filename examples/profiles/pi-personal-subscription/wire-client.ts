import { lstat, readFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { dirname, isAbsolute } from "node:path";

const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_CAPABILITY_BYTES = 4 * 1024;

/* Exported so `wire-parity.test.ts` can ratchet the artifact rows against the
   core wire vocabulary. A profile cannot import tend, so a copy is the only
   option; a copy nobody checks is the thing to avoid. */
export const SAFE_FAILURES = {
	"agent-request-invalid": "The Tend agent request is invalid.",
	"agent-unauthorized": "The Tend agent capability is unavailable.",
	"artifact-already-exists": "The Tend artifact already exists.",
	"artifact-archived": "The Tend artifact is archived.",
	"artifact-not-found": "The Tend artifact is unavailable.",
	"artifact-request-invalid": "The Tend artifact request is invalid.",
	"artifact-revision-conflict": "The Tend artifact revision has changed.",
	"artifact-store-unavailable": "The Tend artifact store is unavailable.",
	"context-unavailable": "The context is unavailable.",
	"context-command-unavailable": "The context command is unavailable.",
	"context-command-input-invalid": "The context command input is invalid.",
	"context-command-failed": "The context command could not complete.",
	"context-command-output-invalid": "The context command output is invalid.",
	"session-unavailable": "The Tend session is unavailable.",
} as const;

type SafeFailureCode = keyof typeof SAFE_FAILURES;

export interface TendWireRequest {
	readonly socketPath: string;
	readonly method: "GET" | "POST";
	readonly path: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: string | undefined;
	readonly signal: AbortSignal | undefined;
}

export interface TendWireResponse {
	readonly status: number;
	readonly body: string;
}

interface TendCapability {
	readonly version: 1;
	readonly socketPath: string;
	readonly token: string;
}

export class TendWireError extends Error {
	readonly code: "TEND_AGENT_BRIDGE_FAILED" | SafeFailureCode;

	constructor(
		code: "TEND_AGENT_BRIDGE_FAILED" | SafeFailureCode = "TEND_AGENT_BRIDGE_FAILED",
		message = "Tend agent bridge request failed",
	) {
		super(message);
		this.code = code;
		this.name = "TendWireError";
	}
}

export interface TendWireClientDependencies {
	readonly getCapabilityFilePath: () => string;
	readonly readCapabilityFile: (path: string) => Promise<string>;
	readonly request: (request: TendWireRequest) => Promise<TendWireResponse>;
}

export interface TendWireClient {
	inspectArtifacts(signal?: AbortSignal): Promise<unknown>;
	inspect(
		page?: {
			readonly contextCursor?: string;
			readonly contextLimit?: number;
			readonly cursor?: string;
			readonly limit?: number;
		},
		signal?: AbortSignal,
	): Promise<unknown>;
	invokeContextCommand(
		command: {
			readonly contextId: string;
			readonly commandId: string;
			readonly input: unknown;
			readonly invocationId: string;
		},
		signal?: AbortSignal,
	): Promise<unknown>;
	listContextCommands(contextId: string, signal?: AbortSignal): Promise<unknown>;
	manageSession(
		command: TendManageSessionCommand,
		signal?: AbortSignal,
	): Promise<unknown>;
	manageArtifact(
		command: TendArtifactCommand,
		signal?: AbortSignal,
	): Promise<unknown>;
	reportActivity(
		activity: "running" | "idle" | "requires-attention",
		signal?: AbortSignal,
	): Promise<unknown>;
}

export interface TendArtifactDocument {
	readonly version: 1;
	readonly rootComponentId: string;
	readonly components: readonly {
		readonly id: string;
		readonly type: string;
		readonly properties?: Readonly<Record<string, unknown>>;
		readonly children?: readonly string[];
	}[];
	readonly data: Readonly<Record<string, unknown>>;
}

export type TendArtifactCommand =
	| {
			readonly action: "create";
			readonly artifactId: string;
			readonly title: string;
			readonly document: TendArtifactDocument;
	  }
	| {
			readonly action: "update";
			readonly artifactId: string;
			readonly expectedRevision: number;
			readonly title?: string;
			readonly document?: TendArtifactDocument;
	  }
	| {
			readonly action: "archive";
			readonly artifactId: string;
			readonly expectedRevision: number;
	  };

export type TendManageSessionCommand =
	| {
			readonly action: "send-input";
			readonly targetSessionId: string;
			readonly input: string;
	  }
	| {
			readonly action: "transfer";
			readonly targetSessionId: string;
			readonly toContextId: string;
	  }
	| {
			readonly action: "archive";
			readonly targetSessionId: string;
	  }
	| {
			readonly action: "set-display-name";
			readonly targetSessionId: string;
			readonly displayName: string | null;
	  }
	| {
			readonly action: "set-status";
			readonly status: string | null;
	  };

function parseCapability(source: string): TendCapability {
	const value = JSON.parse(source) as Partial<TendCapability>;
	if (
		typeof value !== "object" ||
		value === null ||
		Array.isArray(value) ||
		Object.keys(value).sort().join(",") !== "socketPath,token,version" ||
		value.version !== 1 ||
		typeof value.socketPath !== "string" ||
		!isAbsolute(value.socketPath) ||
		typeof value.token !== "string" ||
		!/^[A-Za-z0-9_-]{43}$/.test(value.token)
	) {
		throw new TendWireError();
	}
	return value as TendCapability;
}

function parseResponse(response: TendWireResponse): unknown {
	const value = JSON.parse(response.body) as {
		readonly protocolVersion?: unknown;
		readonly ok?: unknown;
		readonly result?: unknown;
		readonly error?: { readonly code?: unknown; readonly message?: unknown };
	};
	if (response.status >= 200 && response.status < 300) {
		if (value.protocolVersion !== 1 || value.ok !== true || !("result" in value)) {
			throw new TendWireError();
		}
		return value.result;
	}
	const code = value.error?.code;
	if (
		value.protocolVersion === 1 &&
		value.ok === false &&
		typeof code === "string" &&
		code in SAFE_FAILURES &&
		value.error?.message === SAFE_FAILURES[code as SafeFailureCode]
	) {
		throw new TendWireError(
			code as SafeFailureCode,
			SAFE_FAILURES[code as SafeFailureCode],
		);
	}
	throw new TendWireError();
}

export function createTendWireClient(dependencies: TendWireClientDependencies): TendWireClient {
	async function call(
		method: "GET" | "POST",
		path: string,
		body: string | undefined,
		signal: AbortSignal | undefined,
	): Promise<unknown> {
		try {
			const capability = parseCapability(
				await dependencies.readCapabilityFile(dependencies.getCapabilityFilePath()),
			);
			const response = await dependencies.request({
				socketPath: capability.socketPath,
				method,
				path,
				headers: {
					accept: "application/json",
					authorization: `Bearer ${capability.token}`,
					...(body === undefined ? {} : { "content-type": "application/json" }),
				},
				body,
				signal,
			});
			return parseResponse(response);
		} catch (error) {
			throw error instanceof TendWireError ? error : new TendWireError();
		}
	}

	return {
		inspectArtifacts(signal) {
			return call("GET", "/v1/agent/artifacts", undefined, signal);
		},
		inspect(page = {}, signal) {
			const query = new URLSearchParams();
			if (page.contextCursor !== undefined) query.set("contextCursor", page.contextCursor);
			if (page.contextLimit !== undefined) query.set("contextLimit", String(page.contextLimit));
			if (page.cursor !== undefined) query.set("cursor", page.cursor);
			if (page.limit !== undefined) query.set("limit", String(page.limit));
			const suffix = query.size === 0 ? "" : `?${query.toString()}`;
			return call("GET", `/v1/agent/inspect${suffix}`, undefined, signal);
		},
		invokeContextCommand(command, signal) {
			return call(
				"POST",
				`/v1/agent/contexts/${encodeURIComponent(command.contextId)}/commands/${encodeURIComponent(command.commandId)}`,
				JSON.stringify({ input: command.input, invocationId: command.invocationId }),
				signal,
			);
		},
		listContextCommands(contextId, signal) {
			return call(
				"GET",
				`/v1/agent/contexts/${encodeURIComponent(contextId)}/commands`,
				undefined,
				signal,
			);
		},
		manageSession(command, signal) {
			return call(
				"POST",
				"/v1/agent/sessions/manage",
				JSON.stringify(command),
				signal,
			);
		},
		manageArtifact(command, signal) {
			return call(
				"POST",
				"/v1/agent/artifacts",
				JSON.stringify(command),
				signal,
			);
		},
		reportActivity(activity, signal) {
			return call(
				"POST",
				"/v1/agent/activity",
				JSON.stringify({ activity }),
				signal,
			);
		},
	};
}

export async function readPrivateCapabilityFile(path: string): Promise<string> {
	try {
		if (!isAbsolute(path)) throw new Error();
		const [file, directory] = await Promise.all([lstat(path), lstat(dirname(path))]);
		const currentUserId = process.getuid?.();
		if (
			!file.isFile() ||
			(file.mode & 0o777) !== 0o600 ||
			!directory.isDirectory() ||
			(directory.mode & 0o777) !== 0o700 ||
			file.uid !== directory.uid ||
			(currentUserId !== undefined && file.uid !== currentUserId) ||
			file.size <= 0 ||
			file.size > MAX_CAPABILITY_BYTES
		) {
			throw new Error();
		}
		return await readFile(path, "utf8");
	} catch {
		throw new TendWireError();
	}
}

export async function requestOverUnixSocket(request: TendWireRequest): Promise<TendWireResponse> {
	return new Promise((resolve, reject) => {
		const http = httpRequest(
			{
				socketPath: request.socketPath,
				method: request.method,
				path: request.path,
				headers: request.headers,
				signal: request.signal,
			},
			(response) => {
				response.setEncoding("utf8");
				let body = "";
				response.on("error", reject);
				response.on("data", (chunk: string) => {
					body += chunk;
					if (Buffer.byteLength(body) > MAX_RESPONSE_BYTES) {
						response.destroy(new TendWireError());
					}
				});
				response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
			},
		);
		http.on("error", reject);
		http.end(request.body);
	});
}

export function createDefaultTendWireClient(
	environment: Readonly<Record<string, string | undefined>> = process.env,
): TendWireClient {
	return createTendWireClient({
		getCapabilityFilePath: () => {
			const path = environment.TEND_AGENT_CAPABILITY_FILE;
			if (!path) throw new TendWireError();
			return path;
		},
		readCapabilityFile: readPrivateCapabilityFile,
		request: requestOverUnixSocket,
	});
}
