import type { KitTimers } from "tend/kit";
import { isRecord } from "./decode";
import { messageOf } from "./errors";
import { clip, oneLine } from "./text";

/**
 * A monitor's code, compiled once and run bounded (docs/worker-monitors.md).
 *
 * A Worker writes the body of `async function check(api)`; this module turns
 * that TypeScript into a function at add time and runs it under a timeout on
 * every loop tick. It is node-free on purpose: the compile gate and the run
 * bounds are the contract the skill promises, so they are tested without
 * the daemon. Everything durable — the record, the mail — lives one module
 * over in `worker-monitors.ts` and `monitor-runner.ts`.
 */

export type MonitorStatus = "ok" | "alert";

/** What a monitor's `check` must return. */
export type MonitorReport = { status: MonitorStatus; summary: string; data?: unknown };

/** The last run, as the next one sees it. */
export type MonitorPrevious = {
	status: MonitorStatus | "error";
	summary: string;
	data?: unknown;
	at: string;
};

export type MonitorCommandResult = { exitCode: number; stdout: string; stderr: string };

/** The `api` a monitor body receives. */
export type MonitorApi = {
	/** A command through the managed runner (gh is serialized for you). */
	run(argv: readonly string[], options?: { cwd?: string; timeoutMs?: number }): Promise<MonitorCommandResult>;
	fetch: typeof fetch;
	previous: MonitorPrevious | undefined;
	/** Fires at the monitor's timeout. */
	signal: AbortSignal;
	/** A bounded scratch log kept on the last run record. */
	log(line: string): void;
	/** The instant, in epoch milliseconds, on the station's clock. */
	now(): number;
};

export type MonitorChecker = (api: MonitorApi) => Promise<unknown>;

/** The bounds the contract promises. */
export const MONITOR_SOURCE_MAX_BYTES = 8 * 1_024;
export const MONITOR_SUMMARY_MAX = 240;
export const MONITOR_DATA_MAX_BYTES = 4 * 1_024;
export const MONITOR_LOG_MAX_LINES = 20;
export const MONITOR_LOG_LINE_MAX = 200;

const NO_MODULES = "A monitor cannot import or require modules; use api.run and api.fetch.";
const MODULE_USE = /\b(?:import|require)\s*\(|\bimport\s*\./;

/** A summary as the record carries it: one line of at most 240 characters. */
export const monitorSummary = (value: string): string => clip(oneLine(value), MONITOR_SUMMARY_MAX);

/** The transpiler's own words, one line: its `errors` name the fault where
 *  the thrown message only says "Parse error". */
const transpilerMessage = (error: unknown): string => {
	const errors = (error as { errors?: unknown }).errors;
	if (Array.isArray(errors) && errors.length > 0) {
		return clip(oneLine(errors.map((item: unknown) => messageOf(item)).join("; ")), 400);
	}
	return clip(oneLine(messageOf(error)), 400);
};

/**
 * The body of `async function check(api)` as a function: TypeScript
 * stripped by Bun's transpiler, then built with `Function`. Throws with a
 * speakable sentence for a body that imports, does not parse, or does not
 * build — the add refuses on exactly that sentence.
 */
export const compileMonitor = (source: string): MonitorChecker => {
	if (new TextEncoder().encode(source).byteLength > MONITOR_SOURCE_MAX_BYTES) {
		throw new Error(`The monitor source is over ${MONITOR_SOURCE_MAX_BYTES / 1_024} KiB.`);
	}
	if (MODULE_USE.test(source)) throw new Error(NO_MODULES);
	const wrapped = `async function check(api) {\n${source}\n}\nreturn check;`;
	let javascript: string;
	try {
		javascript = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(wrapped);
	} catch (error) {
		throw new Error(`The monitor does not parse: ${transpilerMessage(error)}`);
	}
	let checker: unknown;
	try {
		checker = new Function(javascript)() as unknown;
	} catch (error) {
		throw new Error(`The monitor does not build: ${clip(oneLine(messageOf(error)), 400)}`);
	}
	if (typeof checker !== "function") throw new Error("The monitor does not build: check is not a function.");
	return checker as MonitorChecker;
};

/** The report as it is stored: status checked, summary one bounded line,
 *  data a JSON value of at most 4 KiB. Anything else is refused. */
export const boundedReport = (value: unknown): MonitorReport => {
	if (!isRecord(value)) throw new Error("The monitor must return { status, summary, data? }.");
	if (value.status !== "ok" && value.status !== "alert") {
		throw new Error('The monitor must return status "ok" or "alert".');
	}
	if (typeof value.summary !== "string") throw new Error("The monitor must return a string summary.");
	const report: MonitorReport = { status: value.status, summary: monitorSummary(value.summary) };
	if (value.data !== undefined) {
		const json = JSON.stringify(value.data);
		if (json === undefined) throw new Error("The monitor's data must be JSON-serializable.");
		const bytes = new TextEncoder().encode(json).byteLength;
		if (bytes > MONITOR_DATA_MAX_BYTES) {
			throw new Error(`The monitor's data serializes to ${bytes} bytes; the limit is ${MONITOR_DATA_MAX_BYTES / 1_024} KiB.`);
		}
		report.data = JSON.parse(json) as unknown;
	}
	return report;
};

export type MonitorRunTools = {
	run: MonitorApi["run"];
	previous: MonitorPrevious | undefined;
	/** What the run's deadline is armed on and its duration read from. */
	clock: KitTimers;
	/** The HTTP the checker's `api.fetch` reaches, its signal joined to the run's. */
	fetch: typeof fetch;
};

export type MonitorRun = { report: MonitorReport; log: string[]; durationMs: number };

/**
 * One bounded run: the checker under `timeoutMs`, its `api.signal` aborted
 * and the run refused as timed out when the clock wins, its commands capped
 * to the same budget. A throw, a timeout and a malformed report all throw
 * here with the sentence the record and the mail carry.
 */
export const runMonitorOnce = async (
	checker: MonitorChecker,
	tools: MonitorRunTools,
	timeoutMs: number,
): Promise<MonitorRun> => {
	const controller = new AbortController();
	const log: string[] = [];
	const api: MonitorApi = {
		run: (argv, options = {}) =>
			tools.run(argv, {
				...options,
				timeoutMs: Math.min(options.timeoutMs ?? timeoutMs, timeoutMs),
			}),
		fetch: ((input, init) =>
			tools.fetch(input, {
				...init,
				signal: init?.signal ? AbortSignal.any([controller.signal, init.signal]) : controller.signal,
			})) as typeof fetch,
		previous: tools.previous,
		now: () => tools.clock.now(),
		signal: controller.signal,
		log: (line) => {
			log.push(clip(oneLine(String(line)), MONITOR_LOG_LINE_MAX));
			if (log.length > MONITOR_LOG_MAX_LINES) log.shift();
		},
	};
	const started = tools.clock.now();
	let timer: unknown;
	const timedOut = new Promise<never>((_, reject) => {
		timer = tools.clock.setTimeout(() => {
			const error = new Error(`The monitor timed out after ${timeoutMs}ms.`);
			controller.abort(error);
			reject(error);
		}, timeoutMs);
	});
	try {
		const value = await Promise.race([checker(api), timedOut]);
		return { report: boundedReport(value), log, durationMs: tools.clock.now() - started };
	} finally {
		if (timer !== undefined) tools.clock.clearTimeout(timer);
	}
};
