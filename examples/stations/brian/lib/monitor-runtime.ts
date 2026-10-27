import type { IsolateAnswer, IsolateApi, IsolateRunInput } from "tend";
import type { KitTimers } from "tend/kit";
import { isRecord, isStringArray } from "./decode";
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

export type CompiledCheck = { readonly javascript: string };

export const MONITOR_SOURCE_MAX_BYTES = 8 * 1_024;
export const MONITOR_SUMMARY_MAX = 240;
export const MONITOR_DATA_MAX_BYTES = 4 * 1_024;
export const MONITOR_LOG_MAX_LINES = 20;
export const MONITOR_LOG_LINE_MAX = 200;

export const monitorSummary = (value: string): string => clip(oneLine(value), MONITOR_SUMMARY_MAX);

const transpilerMessage = (error: unknown): string => {
	const errors = (error as { errors?: unknown }).errors;
	if (Array.isArray(errors) && errors.length > 0) {
		return clip(oneLine(errors.map((item: unknown) => messageOf(item)).join("; ")), 400);
	}
	return clip(oneLine(messageOf(error)), 400);
};

export const compileMonitor = (source: string): CompiledCheck => {
	if (new TextEncoder().encode(source).byteLength > MONITOR_SOURCE_MAX_BYTES) {
		throw new Error(`The monitor source is over ${MONITOR_SOURCE_MAX_BYTES / 1_024} KiB.`);
	}
	try {
		return { javascript: new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(`async function check(api) {\n${source}\n}`) };
	} catch (error) {
		throw new Error(`The monitor does not parse: ${transpilerMessage(error)}`);
	}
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
	isolate(input: IsolateRunInput): Promise<IsolateAnswer>;
	run(argv: readonly string[], options: { cwd?: string; timeoutMs: number; signal: AbortSignal }): Promise<MonitorCommandResult>;
	previous: MonitorPrevious | undefined;
	input: unknown;
	clock: KitTimers;
	fetch: typeof fetch;
};

export type MonitorRun = { report: MonitorReport; log: string[]; durationMs: number };

const IN_ISOLATE = String.raw`
const bridge = api;
const headersOf = (pairs) => Object.freeze({
  get: (name) => {
    const key = String(name).toLowerCase();
    const found = pairs.find((pair) => pair[0] === key);
    return found === undefined ? null : found[1];
  },
});
const responseOf = (answer) => Object.freeze({
  ok: answer.status >= 200 && answer.status < 300,
  status: answer.status,
  statusText: answer.statusText,
  url: answer.url,
  headers: headersOf(answer.headers),
  text: async () => answer.body,
  json: async () => JSON.parse(answer.body),
});
const input = await bridge.input();
const requestOf = (init) => init === undefined || init === null ? {} : { method: init.method, headers: init.headers, body: init.body };
return await check(Object.freeze({
  run: (argv, options) => bridge.run(argv, options === undefined || options === null ? {} : { cwd: options.cwd, timeoutMs: options.timeoutMs }),
  fetch: async (input, init) => responseOf(await bridge.fetch(String(input), requestOf(init))),
  log: (line) => { bridge.log(String(line)); },
  now: () => STARTED,
  previous: PREVIOUS,
  input,
  signal: Object.freeze({ aborted: false, reason: undefined, addEventListener: () => {}, removeEventListener: () => {}, throwIfAborted: () => {} }),
}));
`;

const isolateSourceOf = (check: CompiledCheck, started: number, previous: MonitorPrevious | undefined): string =>
	`${check.javascript}\nconst STARTED = ${started};\nconst PREVIOUS = ${previous === undefined ? "undefined" : JSON.stringify(previous)};\n${IN_ISOLATE}`;

const optionalOf = <T>(value: unknown, holds: (candidate: unknown) => candidate is T, refusal: string): T | undefined => {
	if (value === undefined || value === null) return undefined;
	if (!holds(value)) throw new Error(refusal);
	return value;
};

const isString = (value: unknown): value is string => typeof value === "string";
const isPositive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const isHeaders = (value: unknown): value is Record<string, string> =>
	isRecord(value) && Object.values(value).every(isString);

const reportOf = (answer: IsolateAnswer, timeoutMs: number): MonitorReport => {
	if (answer.kind === "returned") return boundedReport(answer.value);
	if (answer.kind === "threw") throw new Error(answer.message);
	if (answer.kind === "timed-out") throw new Error(`The monitor timed out after ${timeoutMs}ms.`);
	throw new Error(answer.reason);
};

export const runMonitorOnce = async (
	check: CompiledCheck,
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
	const signalOf = (call: { signal: AbortSignal }) => AbortSignal.any([controller.signal, call.signal]);
	const api: IsolateApi = {
		run: ([argv, options], call) => {
			if (!isStringArray(argv) || argv.length === 0) throw new Error("api.run takes an argv: a non-empty array of strings.");
			const given = isRecord(options) ? options : {};
			const cwd = optionalOf(given.cwd, isString, "api.run's cwd is a path.");
			const limit = optionalOf(given.timeoutMs, isPositive, "api.run's timeoutMs is a positive number.");
			return tools.run(argv, {
				...(cwd === undefined ? {} : { cwd }),
				timeoutMs: Math.min(limit ?? timeoutMs, timeoutMs),
				signal: signalOf(call),
			});
		},
		fetch: async ([url, init], call) => {
			if (!isString(url)) throw new Error("api.fetch takes a URL.");
			const given = isRecord(init) ? init : {};
			const method = optionalOf(given.method, isString, "api.fetch's method is a word.");
			const headers = optionalOf(given.headers, isHeaders, "api.fetch's headers are an object of strings.");
			const body = optionalOf(given.body, isString, "api.fetch's body is a string.");
			const response = await tools.fetch(url, { method, headers, body, signal: signalOf(call) });
			return {
				status: response.status,
				statusText: response.statusText,
				url: response.url,
				headers: [...response.headers],
				body: await response.text(),
			};
		},
		input: () => tools.input ?? null,
		log: ([line]) => {
			log.push(clip(oneLine(String(line)), MONITOR_LOG_LINE_MAX));
			if (log.length > MONITOR_LOG_MAX_LINES) log.shift();
		},
	};
	const started = tools.clock.now();
	try {
		const answer = await Promise.race([
			tools.isolate({ source: isolateSourceOf(check, started, tools.previous), api, timeoutMs }),
			stopping.promise,
		]);
		return { report: reportOf(answer, timeoutMs), log, durationMs: tools.clock.now() - started };
	} finally {
		stop.removeEventListener("abort", onStop);
		controller.abort(new Error("The monitor's run ended."));
	}
};
