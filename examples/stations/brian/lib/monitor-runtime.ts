import type { KitTimers } from "tend/kit";
import { isRecord } from "./decode";
import { messageOf } from "./errors";
import { clip, oneLine } from "./text";


export type MonitorStatus = "ok" | "alert";

export type MonitorReport = { status: MonitorStatus; summary: string; data?: unknown };

export type MonitorPrevious = {
	status: MonitorStatus | "error";
	summary: string;
	data?: unknown;
	at: string;
};

export type MonitorCommandResult = { exitCode: number; stdout: string; stderr: string };

export type MonitorApi = {
	run(argv: readonly string[], options?: { cwd?: string; timeoutMs?: number }): Promise<MonitorCommandResult>;
	fetch: typeof fetch;
	previous: MonitorPrevious | undefined;
	signal: AbortSignal;
	log(line: string): void;
	now(): number;
};

export type MonitorChecker = (api: MonitorApi) => Promise<unknown>;

export const MONITOR_SOURCE_MAX_BYTES = 8 * 1_024;
export const MONITOR_SUMMARY_MAX = 240;
export const MONITOR_DATA_MAX_BYTES = 4 * 1_024;
export const MONITOR_LOG_MAX_LINES = 20;
export const MONITOR_LOG_LINE_MAX = 200;

const NO_MODULES = "A monitor cannot import or require modules; use api.run and api.fetch.";
const MODULE_USE = /\b(?:import|require)\s*\(|\bimport\s*\./;
const SHADOWED = ["Bun", "process", "globalThis", "global", "self", "Function", "eval", "fetch", "WebSocket", "Worker", "require"] as const;
const GLOBAL_USE = new RegExp(`(?<![.\\w$])(${SHADOWED.join("|")})(?![\\w$])`);
const PROTOTYPE_CHAIN = /\b(constructor|__proto__|prototype)\b/;
const ESCAPED_NAME = /\\u/;
const QUOTED_OR_COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g;
const REACH = "it reaches only api (api.run, api.fetch, api.log).";

const scopeRefusalOf = (source: string): string | undefined => {
	const chain = PROTOTYPE_CHAIN.exec(source);
	if (chain !== null) return `A monitor cannot use ${chain[1]}; ${REACH}`;
	const bare = source.replace(QUOTED_OR_COMMENT, " ");
	if (ESCAPED_NAME.test(bare)) return `A monitor cannot write a \\u escape outside a string; ${REACH}`;
	const found = GLOBAL_USE.exec(bare);
	return found === null ? undefined : `A monitor cannot use ${found[1]}; ${REACH}`;
};

export const monitorSummary = (value: string): string => clip(oneLine(value), MONITOR_SUMMARY_MAX);

const transpilerMessage = (error: unknown): string => {
	const errors = (error as { errors?: unknown }).errors;
	if (Array.isArray(errors) && errors.length > 0) {
		return clip(oneLine(errors.map((item: unknown) => messageOf(item)).join("; ")), 400);
	}
	return clip(oneLine(messageOf(error)), 400);
};

export const compileMonitor = (source: string): MonitorChecker => {
	if (new TextEncoder().encode(source).byteLength > MONITOR_SOURCE_MAX_BYTES) {
		throw new Error(`The monitor source is over ${MONITOR_SOURCE_MAX_BYTES / 1_024} KiB.`);
	}
	if (MODULE_USE.test(source)) throw new Error(NO_MODULES);
	const refusal = scopeRefusalOf(source);
	if (refusal !== undefined) throw new Error(refusal);
	const wrapped = `async function check(api) {\n${source}\n}\nreturn check;`;
	let javascript: string;
	try {
		javascript = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(wrapped);
	} catch (error) {
		throw new Error(`The monitor does not parse: ${transpilerMessage(error)}`);
	}
	let checker: unknown;
	try {
		checker = new Function(...SHADOWED, `return (function () {\n"use strict";\n${javascript}\n})();`)() as unknown;
	} catch (error) {
		throw new Error(`The monitor does not build: ${clip(oneLine(messageOf(error)), 400)}`);
	}
	if (typeof checker !== "function") throw new Error("The monitor does not build: check is not a function.");
	return checker as MonitorChecker;
};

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
	run(argv: readonly string[], options: { cwd?: string; timeoutMs: number; signal: AbortSignal }): Promise<MonitorCommandResult>;
	previous: MonitorPrevious | undefined;
	clock: KitTimers;
	fetch: typeof fetch;
};

export type MonitorRun = { report: MonitorReport; log: string[]; durationMs: number };

export const runMonitorOnce = async (
	checker: MonitorChecker,
	tools: MonitorRunTools,
	timeoutMs: number,
	stop: AbortSignal,
): Promise<MonitorRun> => {
	const controller = new AbortController();
	const stopping = Promise.withResolvers<never>();
	const onStop = () => {
		controller.abort(stop.reason);
		stopping.reject(new Error("The monitor stopped with its station."));
	};
	stop.addEventListener("abort", onStop, { once: true });
	if (stop.aborted) onStop();
	const log: string[] = [];
	const api: MonitorApi = {
		run: (argv, options = {}) =>
			tools.run(argv, {
				...options,
				timeoutMs: Math.min(options.timeoutMs ?? timeoutMs, timeoutMs),
				signal: controller.signal,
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
		const value = await Promise.race([checker(api), timedOut, stopping.promise]);
		return { report: boundedReport(value), log, durationMs: tools.clock.now() - started };
	} finally {
		stop.removeEventListener("abort", onStop);
		if (timer !== undefined) tools.clock.clearTimeout(timer);
	}
};
