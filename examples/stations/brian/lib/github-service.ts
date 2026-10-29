import { createHash } from "node:crypto";

import { githubOperation, githubPullOf, isGitHubRead } from "./github-argv";
import type {
	ManagedCommandOptions,
	ManagedCommandResult,
	ManagedCommandRunner,
} from "./managed-command";


export { githubOperation, isGitHubRead, isRepeatableGitHubWrite } from "./github-argv";

type QueuedCommand = {
	requestId: string;
	requestKey: string;
	source: string;
	operation: string;
	queuedAt: number;
	ahead: number;
	writesTo: number | null;
	runner: ManagedCommandRunner;
	argv: readonly string[];
	options: ManagedCommandOptions | undefined;
	resolve(result: ManagedCommandResult): void;
	reject(error: unknown): void;
};

const GITHUB_COMMAND_SERVICE_VERSION = 3 as const;

export const GITHUB_CONCURRENCY = 4;

export type GitHubLine = { waitedMs: number; behind: number; answeringMs: number };

export type GitHubCommandService = {
	version: typeof GITHUB_COMMAND_SERVICE_VERSION;
	run(
		runner: ManagedCommandRunner,
		argv: readonly string[],
		options?: ManagedCommandOptions,
	): Promise<ManagedCommandResult>;
	line(since: number): GitHubLine | null;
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
	queueDepth: number;
	waitMs?: number;
	active?: number;
	durationMs?: number;
	outcome?: "success" | "failure" | "error";
	exitCode?: number;
};

type GitHubCommandServiceOptions = {
	record: (event: GitHubCommandEvent) => void;
	now: () => number;
	requestId: () => string;
	pid: number;
	concurrency: number;
};

const commandKey = (
	argv: readonly string[],
	options: ManagedCommandOptions | undefined,
): string => JSON.stringify([argv, options?.cwd ?? null, options?.timeoutMs ?? null, options?.keepTail ?? null]);

const requestFingerprint = (key: string): string =>
	createHash("sha256").update(key).digest("hex").slice(0, 12);

const isOwnFrame = (frame: string) =>
	/\/(?:github-service|github-budget|managed-command)\.[cm]?[jt]s:\d+/.test(frame) ||
	/node:internal|\(native\)/.test(frame);
const callsiteOf = (frame: string): string | undefined => {
	const match = frame.match(/(?:\(|\s)(?:file:\/\/)?([^()\s]+):(\d+):\d+\)?$/);
	if (match === null) return undefined;
	const file = match[1] ?? "unknown";
	const stationAt = file.lastIndexOf("/stations/");
	return `${stationAt >= 0 ? file.slice(stationAt + 1) : file}:${match[2]}`;
};
const sourceFromStack = (): string => {
	const frames = new Error().stack?.split("\n").slice(1) ?? [];
	return frames.filter((frame) => !isOwnFrame(frame)).map(callsiteOf).find((callsite) => callsite !== undefined) ?? "unknown";
};

const safeSource = (source: string | undefined): string => {
	const value = source?.trim().replace(/[\u0000-\u001f\u007f]/g, "");
	return value === undefined || value === "" ? sourceFromStack() : value.slice(0, 240);
};

export const createGitHubCommandService = (
	options: GitHubCommandServiceOptions,
): GitHubCommandService => {
	const queue: QueuedCommand[] = [];
	const inFlight = new Map<
		string,
		{ requestId: string; result: Promise<ManagedCommandResult> }
	>();
	const unfinished = new Map<string, { queuedAt: number; startedAt: number | null; ahead: number }>();
	const writing = new Set<number>();
	const { now, concurrency } = options;
	const nextRequestId = options.requestId;
	const pid = options.pid;
	let active = 0;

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
				queueDepth: queue.length + active,
				...extra,
			});
		} catch {
		}
	};

	const isFree = (command: QueuedCommand): boolean => command.writesTo === null || !writing.has(command.writesTo);

	const start = (command: QueuedCommand): void => {
		active += 1;
		if (command.writesTo !== null) writing.add(command.writesTo);
		const startedAt = now();
		unfinished.set(command.requestId, { queuedAt: command.queuedAt, startedAt, ahead: command.ahead });
		record(command, "started", { waitMs: startedAt - command.queuedAt, active });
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
				active -= 1;
				if (command.writesTo !== null) writing.delete(command.writesTo);
				unfinished.delete(command.requestId);
				pump();
			});
	};

	const pump = (): void => {
		while (active < concurrency) {
			const index = queue.findIndex(isFree);
			if (index < 0) return;
			const [command] = queue.splice(index, 1);
			start(command!);
		}
	};

	const line = (since: number): GitHubLine | null => {
		const at = now();
		const lines = [...unfinished.values()]
			.filter((each) => each.queuedAt >= since)
			.map((each) => ({ waitedMs: (each.startedAt ?? at) - each.queuedAt, behind: each.ahead, answeringMs: each.startedAt === null ? 0 : at - each.startedAt }));
		return lines.sort((a, b) => b.waitedMs - a.waitedMs || b.answeringMs - a.answeringMs)[0] ?? null;
	};

	return {
		version: GITHUB_COMMAND_SERVICE_VERSION,
		line,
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
			const writesTo = key === undefined ? githubPullOf(argv) : null;
			const ahead = queue.length + active;
			unfinished.set(requestId, { queuedAt, startedAt: null, ahead });
			const result = new Promise<ManagedCommandResult>((resolve, reject) => {
				queue.push({ ...command, queuedAt, ahead, writesTo, runner, argv, options, resolve, reject });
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

const SERVICE_RUNNER = Symbol.for("tend.github-command-runner");
type ServiceRunner = ManagedCommandRunner & { [SERVICE_RUNNER]?: true };

export const cautiousGitHubRunner = (
	 runner: ManagedCommandRunner,
	service: GitHubCommandService,
): ManagedCommandRunner => {
	if ((runner as ServiceRunner)[SERVICE_RUNNER] === true) return runner;
	const wrapped: ServiceRunner = {
		[SERVICE_RUNNER]: true,
		run: (argv, options) =>
			argv[0] === "gh" ? service.run(runner, argv, options) : runner.run(argv, options),
	};
	return wrapped;
};
