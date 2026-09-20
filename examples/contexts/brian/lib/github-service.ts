import { createHash, randomUUID } from "node:crypto";

import { githubOperation, isGitHubRead } from "./github-argv";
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
 * serialized too, but are never coalesced. What a `gh` argv is — a read or a
 * write, and its label — is `github-argv.ts`'s.
 */

export { githubOperation, isGitHubRead } from "./github-argv";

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

const commandKey = (
	argv: readonly string[],
	options: ManagedCommandOptions | undefined,
): string => JSON.stringify([argv, options?.cwd ?? null, options?.timeoutMs ?? null]);

const requestFingerprint = (key: string): string =>
	createHash("sha256").update(key).digest("hex").slice(0, 12);

/* A frame of the runner's own — this file, the budget, the managed command — or of the runtime's: not the caller's. */
const isOwnFrame = (frame: string) =>
	/\/(?:github-service|github-budget|managed-command)\.[cm]?[jt]s:\d+/.test(frame) ||
	/node:internal|\(native\)/.test(frame);
/** `contexts/…/file.ts:line` where the frame names a file, else nothing. */
const callsiteOf = (frame: string): string | undefined => {
	const match = frame.match(/(?:\(|\s)(?:file:\/\/)?([^()\s]+):(\d+):\d+\)?$/);
	if (match === null) return undefined;
	const file = match[1] ?? "unknown";
	const contextAt = file.lastIndexOf("/contexts/");
	return `${contextAt >= 0 ? file.slice(contextAt + 1) : file}:${match[2]}`;
};
const sourceFromStack = (): string => {
	const frames = new Error().stack?.split("\n").slice(1) ?? [];
	return frames.filter((frame) => !isOwnFrame(frame)).map(callsiteOf).find((callsite) => callsite !== undefined) ?? "unknown";
};

const safeSource = (source: string | undefined): string => {
	const value = source?.trim().replace(/[\u0000-\u001f\u007f]/g, "");
	return value === undefined || value === "" ? sourceFromStack() : value.slice(0, 240);
};

const createGitHubCommandService = (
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

const isCurrentGitHubCommandService = (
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
