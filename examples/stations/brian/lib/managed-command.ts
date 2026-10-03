import type { KitTimers } from "tend/kit";
import { cautiousGitHubRunner, type GitHubCommandService } from "./github-service";
import { routedGitHubRunner } from "./github-requests";
import { isRecord } from "./decode";
import type { Tend } from "tend";

export type ManagedCommandResult = {
	exitCode: number;
	stdout: string;
	stderr: string;
};

export type ManagedCommandOptions = {
	cwd?: string;
	/** Variables the command needs beyond the daemon's own: spread over `process.env` for this run. */
	env?: Readonly<Record<string, string>>;
	timeoutMs?: number;
	signal?: AbortSignal;
	/** A caller that reclaims the checkout can join the actual child and its output pipes. */
	onReaped?: (reaped: Promise<void>) => void;
	/** Stable telemetry label for the code path that requested the command. */
	source?: string;
};

export interface ManagedCommandRunner {
	run(
		argv: readonly string[],
		options?: ManagedCommandOptions,
	): Promise<ManagedCommandResult>;
}

export interface ManagedCommandHost {
	manage<T>(start: () => {
		result: Promise<T>;
		teardown(): void | Promise<void>;
	}): Promise<T>;
}

/**
 * Run a command that must succeed. A non-zero exit throws with the command's
 * own stderr — the one sentence every reader here used to compose for itself.
 */
export const runChecked = async (
	runner: ManagedCommandRunner,
	argv: readonly string[],
	options?: ManagedCommandOptions,
): Promise<string> => {
	const result = await runner.run(argv, options);
	if (result.exitCode !== 0) {
		const detail = result.stderr.trim().slice(0, 2_000);
		throw new Error(
			`${argv[0] ?? "command"} exited with status ${result.exitCode}.${
				detail.length === 0 ? "" : ` ${detail}`
			}`,
		);
	}
	return result.stdout;
};

/** `runChecked`, then the stdout as JSON. A body that is not JSON, or not an
 *  object or array, is refused as an invalid response from the command. */
export const runJson = async (
	runner: ManagedCommandRunner,
	argv: readonly string[],
	options?: ManagedCommandOptions,
): Promise<unknown> => {
	const stdout = await runChecked(runner, argv, options);
	const invalidResponse = () => new Error(`${argv[0] ?? "command"} returned an invalid response.`);
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout) as unknown;
	} catch {
		throw invalidResponse();
	}
	if (!isRecord(parsed) && !Array.isArray(parsed)) throw invalidResponse();
	return parsed;
};

export type CommandDefaults = { timeoutMs?: number; githubRequests?: { to: string }; };

/** The patience one command gets by default; the budgeted runner escalates
 *  from it on a read that timed out. */
export const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_TERM_GRACE_MS = 250;
const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1_024 * 1_024;

const positiveBound = (value: number, fallback: number): number =>
	Number.isSafeInteger(value) && value > 0 ? value : fallback;

const drain = async (
	stream: ReadableStream<Uint8Array>,
	maximum: number,
): Promise<{ text: string; overflow: boolean }> => {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let captured = 0;
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (captured < maximum) {
				const kept = value.slice(0, maximum - captured);
				chunks.push(kept);
				captured += kept.byteLength;
			}
		}
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(captured);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: new TextDecoder().decode(bytes), overflow: total > maximum };
};

export type CommandIo = {
	clock: KitTimers;
	environment: Readonly<Record<string, string | undefined>>;
	spawn: typeof Bun.spawn;
	signal: typeof process.kill;
	newId: () => string;
	wait: (ms: number, signal?: AbortSignal) => Promise<void>;
	github: GitHubCommandService;
};

const waitsFor = async (
	clock: KitTimers,
	promise: Promise<unknown>,
	milliseconds: number,
): Promise<boolean> => {
	let timer: unknown;
	try {
		return await Promise.race([
			promise.then(
				() => true,
				() => true,
			),
			new Promise<false>((resolve) => {
				timer = clock.setTimeout(() => resolve(false), milliseconds);
			}),
		]);
	} finally {
		if (timer !== undefined) clock.clearTimeout(timer);
	}
};

export const createManagedCommandRunner = (
	tend: ManagedCommandHost & Partial<Pick<Tend, "requests">>,
	io: CommandIo,
	defaults: CommandDefaults = {},
): ManagedCommandRunner => {
	const local: ManagedCommandRunner = {
	run: (argv, options: ManagedCommandOptions = {}): Promise<ManagedCommandResult> => {
		if (argv.length === 0 || argv.some((argument) => typeof argument !== "string")) {
			return Promise.reject(new Error("The command arguments are invalid."));
		}
		if (options.signal?.aborted) return Promise.reject(new Error(`${argv[0]} was cancelled.`));
		const timeoutMs = positiveBound(
			options.timeoutMs ?? defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS,
			DEFAULT_TIMEOUT_MS,
		);
		return tend.manage(() => {
			const child = io.spawn([...argv], {
				...(options.cwd === undefined ? {} : { cwd: options.cwd }),
				env: { ...io.environment, ...options.env },
				detached: true,
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			const exited = child.exited;
			const stdout = drain(child.stdout, DEFAULT_MAX_OUTPUT_BYTES);
			const stderr = drain(child.stderr, DEFAULT_MAX_OUTPUT_BYTES);
			const completed = Promise.all([
				exited,
				stdout,
				stderr,
			]);
			// A failed pipe rejects `completed` early. Joining each member still
			// matters: teardown must stop and reap the child before its owner
			// discards the checkout.
			const reaped = Promise.allSettled([exited, stdout, stderr]).then(() => undefined);
			options.onReaped?.(reaped);
			let completionSettled = false;
			void reaped.then(
				() => {
					completionSettled = true;
				},
				() => {
					completionSettled = true;
				},
			);
			const signalGroup = (signal: NodeJS.Signals): void => {
				try {
					io.signal(-child.pid, signal);
					return;
				} catch {
					// The child may have exited or the platform may lack process groups.
				}
				try {
					child.kill(signal);
				} catch {
					// The completion promise below remains the reaping authority.
				}
			};
			let timeout: unknown;
			const timedOut = new Promise<never>((_, reject) => {
				timeout = io.clock.setTimeout(
					() => reject(new Error(`${argv[0]} timed out after ${timeoutMs}ms.`)),
					timeoutMs,
				);
			});
			let onAbort: () => void = () => {};
			const aborted = new Promise<never>((_, reject) => {
				onAbort = () => reject(new Error(`${argv[0]} was cancelled.`));
				options.signal?.addEventListener("abort", onAbort, { once: true });
				if (options.signal?.aborted) onAbort();
			});
			const result = Promise.race([completed, timedOut, aborted]).then(([exitCode, stdout, stderr]) => {
				if (stdout.overflow || stderr.overflow) {
					throw new Error(`${argv[0]} produced too much output.`);
				}
				return { exitCode, stdout: stdout.text, stderr: stderr.text };
			});
			return {
				result,
				teardown: async () => {
					io.clock.clearTimeout(timeout);
					options.signal?.removeEventListener("abort", onAbort);
					if (!completionSettled) {
						signalGroup("SIGTERM");
						if (!(await waitsFor(io.clock, reaped, DEFAULT_TERM_GRACE_MS))) signalGroup("SIGKILL");
					}
					await reaped;
				},
			};
		});
	},
};
	if (defaults.githubRequests !== undefined) {
		if (tend.requests === undefined) return {
			run: (argv, options) => argv[0] === "gh"
				? Promise.reject(new Error("GitHub routing needs the Tend request handle."))
				: local.run(argv, options),
		};
		return {
			run: (argv, options) => argv[0] !== "gh" ? local.run(argv, options) : tend.manage(() => {
				const controller = new AbortController();
				return {
					result: routedGitHubRunner(tend.requests!, defaults.githubRequests!.to, local, { now: io.clock.now, wait: (ms) => io.wait(ms, controller.signal), newId: io.newId }, controller.signal).run(argv, options),
					teardown: () => controller.abort(),
				};
			}),
		};
	}
	return cautiousGitHubRunner(local, io.github);
};
