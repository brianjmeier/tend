import { cautiousGitHubRunner } from "./github-service";
import { isRecord } from "./decode";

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
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout) as unknown;
	} catch {
		throw new Error(`${argv[0] ?? "command"} returned an invalid response.`);
	}
	if (!isRecord(parsed) && !Array.isArray(parsed)) {
		throw new Error(`${argv[0] ?? "command"} returned an invalid response.`);
	}
	return parsed;
};

type Defaults = {
	timeoutMs?: number;
	termGraceMs?: number;
	maxOutputBytes?: number;
};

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

const waitsFor = async (
	promise: Promise<unknown>,
	milliseconds: number,
): Promise<boolean> => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise.then(
				() => true,
				() => true,
			),
			new Promise<false>((resolve) => {
				timer = setTimeout(() => resolve(false), milliseconds);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
};

export const createManagedCommandRunner = (
	tend: ManagedCommandHost,
	defaults: Defaults = {},
): ManagedCommandRunner => cautiousGitHubRunner({
	run: (argv, options: ManagedCommandOptions = {}): Promise<ManagedCommandResult> => {
		if (argv.length === 0 || argv.some((argument) => typeof argument !== "string")) {
			return Promise.reject(new Error("The command arguments are invalid."));
		}
		const timeoutMs = positiveBound(
			options.timeoutMs ?? defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS,
			DEFAULT_TIMEOUT_MS,
		);
		const termGraceMs = positiveBound(
			defaults.termGraceMs ?? DEFAULT_TERM_GRACE_MS,
			DEFAULT_TERM_GRACE_MS,
		);
		const maxOutputBytes = positiveBound(
			defaults.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
			DEFAULT_MAX_OUTPUT_BYTES,
		);
		return tend.manage(() => {
			const child = Bun.spawn([...argv], {
				...(options.cwd === undefined ? {} : { cwd: options.cwd }),
				...(options.env === undefined ? {} : { env: { ...process.env, ...options.env } }),
				detached: true,
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			const exited = child.exited;
			const completed = Promise.all([
				exited,
				drain(child.stdout, maxOutputBytes),
				drain(child.stderr, maxOutputBytes),
			]);
			let completionSettled = false;
			void completed.then(
				() => {
					completionSettled = true;
				},
				() => {
					completionSettled = true;
				},
			);
			const signalGroup = (signal: NodeJS.Signals): void => {
				try {
					process.kill(-child.pid, signal);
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
			let timeOut!: (error: Error) => void;
			const timedOut = new Promise<Error>((resolve) => {
				timeOut = resolve;
			});
			const timeout = setTimeout(
				() => timeOut(new Error(`${argv[0]} timed out after ${timeoutMs}ms.`)),
				timeoutMs,
			);
			const result = Promise.race([
				completed.then(
					(value) => ({ kind: "complete" as const, value }),
					(error: unknown) => ({ kind: "failure" as const, error }),
				),
				timedOut.then((error) => ({ kind: "failure" as const, error })),
			]).then((first) => {
				if (first.kind === "failure") throw first.error;
				const [exitCode, stdout, stderr] = first.value;
				if (stdout.overflow || stderr.overflow) {
					throw new Error(`${argv[0]} produced too much output.`);
				}
				return { exitCode, stdout: stdout.text, stderr: stderr.text };
			});
			return {
				result,
				teardown: async () => {
					clearTimeout(timeout);
					if (!completionSettled) {
						signalGroup("SIGTERM");
						if (!(await waitsFor(completed, termGraceMs))) signalGroup("SIGKILL");
					}
					await completed.catch(() => {});
				},
			};
		});
	},
});
