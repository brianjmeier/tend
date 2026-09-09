import { createHash, randomUUID } from "node:crypto";

import { createGitHubTelemetry } from "./github-telemetry";
import type {
	ManagedCommandOptions,
	ManagedCommandResult,
	ManagedCommandRunner,
} from "./managed-command";

/**
 * The one process boundary for GitHub CLI traffic in Tend.
 *
 * GitHub's API budget and the machine's connection/process budget are
 * different things. `github-budget.ts` governs the former; this service
 * governs the latter. Every `gh` command is serialized through one queue, and
 * identical reads that overlap share the same child process. Mutations are
 * serialized too, but are never coalesced.
 */

type QueuedCommand = {
	requestId: string;
	requestKey: string;
	source: string;
	operation: string;
	queuedAt: number;
	runner: ManagedCommandRunner;
	argv: readonly string[];
	options: ManagedCommandOptions | undefined;
	resolve(result: ManagedCommandResult): void;
	reject(error: unknown): void;
};

const GITHUB_COMMAND_SERVICE_VERSION = 2 as const;

export type GitHubCommandService = {
	version: typeof GITHUB_COMMAND_SERVICE_VERSION;
	run(
		runner: ManagedCommandRunner,
		argv: readonly string[],
		options?: ManagedCommandOptions,
	): Promise<ManagedCommandResult>;
};

export type GitHubCommandEvent = {
	version: 1;
	at: string;
	pid: number;
	requestId: string;
	requestKey: string;
	phase: "queued" | "coalesced" | "started" | "finished";
	source: string;
	operation: string;
	/** Commands running or waiting after this event was recorded. */
	queueDepth: number;
	waitMs?: number;
	durationMs?: number;
	outcome?: "success" | "failure" | "error";
	exitCode?: number;
};

type GitHubCommandServiceOptions = {
	record?: (event: GitHubCommandEvent) => void;
	now?: () => number;
	requestId?: () => string;
	pid?: number;
};

const explicitMethod = (argv: readonly string[]): string | undefined => {
	for (let index = 0; index < argv.length - 1; index += 1) {
		if (argv[index] === "-X" || argv[index] === "--method") {
			return argv[index + 1]?.toUpperCase();
		}
	}
	return undefined;
};

const fieldValues = (argv: readonly string[]): string[] => {
	const values: string[] = [];
	for (let index = 0; index < argv.length - 1; index += 1) {
		if (["-f", "--raw-field", "-F", "--field"].includes(argv[index] ?? "")) {
			values.push(argv[index + 1] ?? "");
		}
	}
	return values;
};

const READ_SUBCOMMANDS = new Set(["checks", "diff", "list", "status", "view"]);
const READ_COMMANDS = new Set(["pr", "issue", "run", "repo", "release"]);

/**
 * Whether a `gh` argv changes nothing on GitHub. One classifier serves two
 * callers: the service coalesces overlapping reads, and the budgeted runner
 * asks a read again after a timeout. Both err the same way — a missed read
 * only loses an optimization or a retry; mistaking a write for a read could
 * lose or double an action.
 */
export const isGitHubRead = (argv: readonly string[]): boolean => {
	if (argv[0] !== "gh") return false;
	const [, command, sub] = argv;
	if (command === "api") {
		const method = explicitMethod(argv);
		if (method !== undefined && method !== "GET") return false;
		if (argv.some((argument) => argument === "--input" || argument.startsWith("--method="))) {
			return false;
		}
		if (sub === "graphql") {
			const query = fieldValues(argv)
				.map((field) => field.match(/^query=(.*)$/s)?.[1])
				.find((value) => value !== undefined);
			return query === undefined || !/^\s*mutation\b/i.test(query);
		}
		/* `gh api -f ...` defaults to POST for REST endpoints. */
		return method === "GET" || fieldValues(argv).length === 0;
	}
	if (command === "search") return true;
	return command !== undefined && READ_COMMANDS.has(command) && sub !== undefined && READ_SUBCOMMANDS.has(sub);
};

const commandKey = (
	argv: readonly string[],
	options: ManagedCommandOptions | undefined,
): string => JSON.stringify([argv, options?.cwd ?? null, options?.timeoutMs ?? null]);

const requestFingerprint = (key: string): string =>
	createHash("sha256").update(key).digest("hex").slice(0, 12);

const graphqlOperation = (argv: readonly string[]): string => {
	const query = fieldValues(argv)
		.map((field) => field.match(/^query=(.*)$/s)?.[1])
		.find((value) => value !== undefined);
	const named = query?.match(/^\s*(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)\b/i)?.[1];
	return `api graphql ${named ?? "anonymous"}`;
};

/** A label that identifies the kind of request without persisting argv field
 * values, GraphQL bodies, review text, or credentials. */
export const githubOperation = (argv: readonly string[]): string => {
	const command = argv[1] ?? "unknown";
	const subcommand = argv[2] ?? "unknown";
	if (command === "api") {
		if (subcommand === "graphql") return graphqlOperation(argv);
		const method = explicitMethod(argv) ?? (fieldValues(argv).length === 0 ? "GET" : "POST");
		const endpoint = subcommand
			.replace(/^repos\/[^/]+\/[^/]+/, "repos/:owner/:repo")
			.replace(/\/(?:\d+|[0-9a-f]{40})(?=\/|$)/gi, "/:id");
		return `api ${method} ${endpoint}`;
	}
	return `${command} ${subcommand}`;
};

const sourceFromStack = (): string => {
	const frames = new Error().stack?.split("\n").slice(1) ?? [];
	for (const frame of frames) {
		if (
			/\/(?:github-service|github-budget|managed-command)\.[cm]?[jt]s:\d+/.test(frame) ||
			/node:internal|\(native\)/.test(frame)
		) {
			continue;
		}
		const match = frame.match(/(?:\(|\s)(?:file:\/\/)?([^()\s]+):(\d+):\d+\)?$/);
		if (match === null) continue;
		const file = match[1] ?? "unknown";
		const contextAt = file.lastIndexOf("/contexts/");
		return `${contextAt >= 0 ? file.slice(contextAt + 1) : file}:${match[2]}`;
	}
	return "unknown";
};

const safeSource = (source: string | undefined): string => {
	const value = source?.trim().replace(/[\u0000-\u001f\u007f]/g, "");
	return value === undefined || value === "" ? sourceFromStack() : value.slice(0, 240);
};

export const createGitHubCommandService = (
	options: GitHubCommandServiceOptions = {},
): GitHubCommandService => {
	const queue: QueuedCommand[] = [];
	const inFlight = new Map<
		string,
		{ requestId: string; result: Promise<ManagedCommandResult> }
	>();
	const now = options.now ?? (() => Date.now());
	const nextRequestId = options.requestId ?? randomUUID;
	const pid = options.pid ?? process.pid;
	let active = false;

	const record = (
		command: Pick<QueuedCommand, "requestId" | "requestKey" | "source" | "operation">,
		phase: GitHubCommandEvent["phase"],
		extra: Partial<GitHubCommandEvent> = {},
	): void => {
		try {
			options.record?.({
				version: 1,
				at: new Date(now()).toISOString(),
				pid,
				requestId: command.requestId,
				requestKey: command.requestKey,
				phase,
				source: command.source,
				operation: command.operation,
				queueDepth: queue.length + (active ? 1 : 0),
				...extra,
			});
		} catch {
			/* Telemetry must never become the reason a GitHub command failed. */
		}
	};

	const pump = (): void => {
		if (active) return;
		const command = queue.shift();
		if (command === undefined) return;
		active = true;
		const startedAt = now();
		record(command, "started", { waitMs: startedAt - command.queuedAt });
		void command.runner
			.run(command.argv, command.options)
			.then(
				(result) => {
					record(command, "finished", {
						durationMs: now() - startedAt,
						outcome: result.exitCode === 0 ? "success" : "failure",
						exitCode: result.exitCode,
					});
					command.resolve(result);
				},
				(error: unknown) => {
					record(command, "finished", {
						durationMs: now() - startedAt,
						outcome: "error",
					});
					command.reject(error);
				},
			)
			.finally(() => {
				active = false;
				pump();
			});
	};

	return {
		version: GITHUB_COMMAND_SERVICE_VERSION,
		run: (runner, argv, options) => {
			const key = isGitHubRead(argv) ? commandKey(argv, options) : undefined;
			const source = safeSource(options?.source);
			const operation = githubOperation(argv);
			if (key !== undefined) {
				const existing = inFlight.get(key);
				if (existing !== undefined) {
					record(
						{
							requestId: existing.requestId,
							requestKey: requestFingerprint(key),
							source,
							operation,
						},
						"coalesced",
					);
					return existing.result;
				}
			}

			const requestId = nextRequestId();
			const requestKey = requestFingerprint(key ?? commandKey(argv, options));
			const queuedAt = now();
			const command = { requestId, requestKey, source, operation };
			const result = new Promise<ManagedCommandResult>((resolve, reject) => {
				queue.push({ ...command, queuedAt, runner, argv, options, resolve, reject });
				record(command, "queued");
				pump();
			});
			if (key !== undefined) {
				inFlight.set(key, { requestId, result });
				void result.then(
					() => inFlight.delete(key),
					() => inFlight.delete(key),
				);
			}
			return result;
		},
	};
};

const SHARED_SERVICE = Symbol.for("brian.tend.github-command-service");
const SERVICE_RUNNER = Symbol.for("brian.tend.github-command-runner");

export const isCurrentGitHubCommandService = (
	value: unknown,
): value is GitHubCommandService =>
	typeof value === "object" &&
	value !== null &&
	Reflect.get(value, "version") === GITHUB_COMMAND_SERVICE_VERSION &&
	typeof Reflect.get(value, "run") === "function";

const sharedGitHubCommandService = (): GitHubCommandService => {
	const standing = Reflect.get(globalThis, SHARED_SERVICE);
	if (isCurrentGitHubCommandService(standing)) return standing;
	const service = createGitHubCommandService({ record: createGitHubTelemetry().record });
	Reflect.set(globalThis, SHARED_SERVICE, service);
	return service;
};

type ServiceRunner = ManagedCommandRunner & { [SERVICE_RUNNER]?: true };

/** Wrap any runner at a subsystem seam. Managed runners are already wrapped;
 * the brand makes additional wrapping idempotent. */
export const cautiousGitHubRunner = (
	runner: ManagedCommandRunner,
	service: GitHubCommandService = sharedGitHubCommandService(),
): ManagedCommandRunner => {
	if ((runner as ServiceRunner)[SERVICE_RUNNER] === true) return runner;
	const wrapped: ServiceRunner = {
		[SERVICE_RUNNER]: true,
		run: (argv, options) =>
			argv[0] === "gh" ? service.run(runner, argv, options) : runner.run(argv, options),
	};
	return wrapped;
};
