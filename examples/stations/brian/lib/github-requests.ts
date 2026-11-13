import type { StationRequest, Tend } from "tend";

import { isRecord } from "./decode";
import type { ManagedCommandOptions, ManagedCommandResult, ManagedCommandRunner } from "./managed-command";
import { answerFor, settleOnce } from "./request-pass";

export const GITHUB_REQUEST = "github";
const POLL_MS = 500;
const WAIT_MS = 180_000;
const MAX_RESULT_BYTES = 16 * 1024;
const MAX_RECOVERY_PER_PASS = 256;
const active = new Set<string>();

type Requests = Pick<Tend["requests"], "open" | "list" | "forget" | "settle">;
type Command = { argv: string[]; options?: Pick<ManagedCommandOptions, "cwd" | "timeoutMs" | "source"> };
export type GitHubRequestPolicy = { workers: string; repository: string; repositories: readonly string[] };

export const GITHUB_READS: readonly string[] = [
	"gh pr list [-R <repo>] [--state open|closed|merged|all] [--head|--base|--author|--label <value>] [--json <fields>] [--limit <1-100>]",
	"gh pr view <number> [-R <repo>] [--json <fields>] [--jq <the PR check reduction>]",
	"gh pr checks <number> [-R <repo>] [--json <fields>]",
	"gh api [-X GET] repos/<repo>/<path>",
];

export const githubReadsRefusal = (repositories: readonly string[] | null): string =>
	`Fixers reads only these GitHub commands: ${GITHUB_READS.join("; ")}${repositories === null ? "." : `, where <repo> is ${repositories.join(" or ")}.`}`;

type IsRepository = (repository: string) => boolean;
type FlagRule = (value: string) => boolean;

const MAX_LIMIT = 100;
const isValue: FlagRule = (value) => value.length > 0 && !value.startsWith("-") && !/[:"]/.test(value);
const isFields: FlagRule = (value) => /^[A-Za-z]+(,[A-Za-z]+)*$/.test(value);
const isLimit: FlagRule = (value) => /^[1-9][0-9]*$/.test(value) && Number(value) <= MAX_LIMIT;
const isPrNumber = (value: string | undefined): boolean => value !== undefined && /^[1-9][0-9]*$/.test(value);
const BOT_LOGIN = /^[A-Za-z0-9-]+(\[bot\])?$/;
const BOT_SLOT = "__BOT__";
const PR_CHECK_JQ = [
	`(if has("reviews") then .reviews |= ([.[] | select(.author.login == ${BOT_SLOT} and .state != "COMMENTED") | {author: {login: .author.login}, state, commit: {oid: .commit.oid}}] | .[-1:]) else . end)`,
	`(if has("statusCheckRollup") then .statusCheckRollup |= (map(if .__typename == "CheckRun" then {__typename, name, status, conclusion, startedAt} else {__typename, context, state, startedAt} end) | group_by(.name // .context) | map(sort_by(if (.status // "COMPLETED") != "COMPLETED" then "~" else (.startedAt // "") end) | last | del(.startedAt))) else . end)`,
].join(" | ");
const [JQ_BEFORE, JQ_AFTER] = PR_CHECK_JQ.split(BOT_SLOT) as [string, string];

/** The one --jq PRs answers on `gh pr view`: a PR's check fields cut to the review bot's last verdict and each check's latest state. */
export const prCheckJqOf = (bot: string): string => {
	if (!BOT_LOGIN.test(bot)) throw new Error(`${JSON.stringify(bot)} is not a GitHub login.`);
	return `${JQ_BEFORE}${JSON.stringify(bot)}${JQ_AFTER}`;
};

const isPrCheckJq: FlagRule = (value) => {
	const bot = /^"([^"]*)"$/.exec(value.slice(JQ_BEFORE.length, value.length - JQ_AFTER.length))?.[1];
	return bot !== undefined && BOT_LOGIN.test(bot) && prCheckJqOf(bot) === value;
};
const VIEW_FLAGS: Readonly<Record<string, FlagRule>> = { "--json": isFields };
const PR_VIEW_FLAGS: Readonly<Record<string, FlagRule>> = { ...VIEW_FLAGS, "--jq": isPrCheckJq };
const LIST_FLAGS: Readonly<Record<string, FlagRule>> = {
	"--json": isFields,
	"--limit": isLimit,
	"--state": (value) => ["open", "closed", "merged", "all"].includes(value),
	"--head": isValue,
	"--base": isValue,
	"--author": isValue,
	"--label": isValue,
};
const API_ENDPOINT = /^repos\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(\/[A-Za-z0-9_.,\/-]*)?(\?[A-Za-z0-9_.,=&-]*)?$/;

const prReadOf = (argv: readonly string[], repository: string, isRepository: IsRepository): string[] | null => {
	const sub = argv[2];
	const positional = sub === "list" ? 3 : 4;
	if (sub !== "list" && sub !== "view" && sub !== "checks") return null;
	if (sub !== "list" && !isPrNumber(argv[3])) return null;
	const rules = { list: LIST_FLAGS, view: PR_VIEW_FLAGS, checks: VIEW_FLAGS }[sub];
	const rest = argv.slice(positional);
	if (rest.length % 2 !== 0) return null;
	const seen = new Set<string>();
	let repo: string | null = null;
	const kept: string[] = [];
	for (let index = 0; index < rest.length; index += 2) {
		const flag = rest[index]!;
		const value = rest[index + 1]!;
		const name = flag === "-R" ? "--repo" : flag;
		if (seen.has(name)) return null;
		seen.add(name);
		if (name === "--repo") {
			if (!isRepository(value)) return null;
			repo = value;
			continue;
		}
		const rule = rules[name];
		if (rule === undefined || !rule(value)) return null;
		kept.push(name, value);
	}
	return [...argv.slice(0, positional), "--repo", repo ?? repository, ...kept];
};

const apiReadOf = (argv: readonly string[], isRepository: IsRepository): string[] | null => {
	const rest = argv.slice(2);
	const method = rest.length === 3 && (rest[0] === "-X" || rest[0] === "--method") && rest[1]!.toUpperCase() === "GET";
	if (rest.length !== 1 && !method) return null;
	const endpoint = API_ENDPOINT.exec(rest.at(-1)!);
	if (endpoint === null || endpoint[0].split(/[/?]/).includes("..") || !isRepository(endpoint[1]!)) return null;
	return [...argv];
};

export const githubReadOf = (argv: readonly string[], repository: string, isRepository: IsRepository): string[] | null => {
	if (argv[0] !== "gh") return null;
	if (argv[1] === "pr") return prReadOf(argv, repository, isRepository);
	if (argv[1] === "api") return apiReadOf(argv, isRepository);
	return null;
};

const commandOf = (value: unknown, policy: GitHubRequestPolicy): Command | null => {
	if (!isRecord(value) || !Array.isArray(value.argv) || value.argv[0] !== "gh" || !value.argv.every((part) => typeof part === "string")) return null;
	const argv = githubReadOf(value.argv as string[], policy.repository, (repository) => policy.repositories.includes(repository));
	if (argv === null) return null;
	if (value.options !== undefined && (!isRecord(value.options) ||
		(value.options.cwd !== undefined && typeof value.options.cwd !== "string") ||
		(value.options.timeoutMs !== undefined && (typeof value.options.timeoutMs !== "number" || !Number.isSafeInteger(value.options.timeoutMs) || value.options.timeoutMs <= 0)) ||
		(value.options.source !== undefined && typeof value.options.source !== "string") ||
		Object.keys(value.options).some((key) => !["cwd", "timeoutMs", "source"].includes(key)))) return null;
	const given = value.options as Command["options"] | undefined;
	const options = given === undefined ? undefined : {
		...(given.timeoutMs === undefined ? {} : { timeoutMs: given.timeoutMs }),
		...(given.source === undefined ? {} : { source: given.source }),
	};
	return { argv, ...(options === undefined || Object.keys(options).length === 0 ? {} : { options }) };
};

const resultOf = (value: unknown): ManagedCommandResult | null =>
	isRecord(value) && Number.isSafeInteger(value.exitCode) && typeof value.stdout === "string" && typeof value.stderr === "string"
		? { exitCode: value.exitCode as number, stdout: value.stdout, stderr: value.stderr }
		: null;

export const recoverGitHubRequests = async (requests: Requests, to: string): Promise<void> => {
	const { requests: visible } = await requests.list();
	for (const request of visible.filter((item) =>
		item.kind === GITHUB_REQUEST && item.to === to && item.from.kind === "station" &&
		item.outcome.state !== "pending" && !active.has(item.id),
	).slice(0, MAX_RECOVERY_PER_PASS)) {
		await requests.forget({ id: request.id });
	}
};

export const routedGitHubRunner = (
	requests: Requests,
	to: string,
	base: ManagedCommandRunner,
	io: { now: () => number; wait: (ms: number) => Promise<void>; newId: () => string },
	signal?: AbortSignal,
): ManagedCommandRunner => ({
	run: async (argv, options) => {
		if (argv[0] !== "gh") return base.run(argv, options);
		if (githubReadOf(argv, "", () => true) === null) throw new Error(githubReadsRefusal(null));
		if (options?.env !== undefined) throw new Error("A routed GitHub command cannot carry environment overrides.");
		if (signal?.aborted) throw new Error("The GitHub request's station activation ended.");
		await recoverGitHubRequests(requests, to);
		if (signal?.aborted) throw new Error("The GitHub request's station activation ended.");
		const id = `github-${io.newId()}`;
		active.add(id);
		try {
			await requests.open({ id, to, kind: GITHUB_REQUEST, input: { argv: [...argv], ...(options === undefined ? {} : { options: {
				...(options.cwd === undefined ? {} : { cwd: options.cwd }),
				...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
				...(options.source === undefined ? {} : { source: options.source }),
			} }) } });
			const waitMs = options?.timeoutMs ?? WAIT_MS;
			const deadline = io.now() + waitMs;
			for (;;) {
				if (signal?.aborted) throw new Error(`The station activation ended while GitHub request ${id} was pending; it may still run in PRs.`);
				const { requests: visible } = await requests.list({ id });
				const outcome = visible[0]?.outcome;
				if (outcome?.state === "refused") {
					await requests.forget({ id });
					throw new Error(outcome.refusal);
				}
				if (outcome?.state === "settled") {
					const result = resultOf(outcome.result);
					await requests.forget({ id });
					if (result === null) throw new Error("Fixers returned an invalid GitHub command result.");
					return result;
				}
				if (visible.length === 0) throw new Error("The GitHub request disappeared before Fixers answered it.");
				if (io.now() >= deadline) throw new Error(`GitHub request ${id} is still pending after ${waitMs} ms; Fixers may still answer it.`);
				await io.wait(Math.min(POLL_MS, deadline - io.now()));
			}
		} finally {
			active.delete(id);
		}
	},
});

export const answerGitHubRequests = async (
	requests: Requests,
	pending: readonly StationRequest[],
	runner: ManagedCommandRunner,
	policy: GitHubRequestPolicy,
): Promise<void> => {
	for (const request of pending) {
		if (request.kind !== GITHUB_REQUEST) continue;
		if (request.from.kind !== "station" || request.from.stationId !== policy.workers) {
			await settleOnce(requests, request.id, { refusal: "Only the Workers station may ask Fixers to read GitHub." });
			continue;
		}
		const command = commandOf(request.input, policy);
		if (command === null) {
			await settleOnce(requests, request.id, { refusal: githubReadsRefusal(policy.repositories) });
			continue;
		}
		let answer: { result: ManagedCommandResult } | { refusal: string };
		try {
			const result = await runner.run(command.argv, command.options);
			answer = new TextEncoder().encode(JSON.stringify(result)).length > MAX_RESULT_BYTES
				? { refusal: "GitHub command ran, but its result exceeds the request's 16 KiB limit." }
				: { result };
		} catch (error) {
			answer = answerFor({ refusal: error instanceof Error ? error.message : "GitHub command failed." });
		}
		await settleOnce(requests, request.id, answer);
	}
};

export type GitHubAnswerer = {
	answer(requests: Requests, runner: ManagedCommandRunner): Promise<void>;
	watch(requests: Requests, runner: ManagedCommandRunner, signal: AbortSignal): Promise<void>;
};

export const gitHubAnswererOf = (
	to: string,
	policy: GitHubRequestPolicy,
	io: { wait: (ms: number, signal: AbortSignal) => Promise<void>; warn: (line: string) => void },
): GitHubAnswerer => {
	let answering: Promise<void> = Promise.resolve();
	const answerPending = async (requests: Requests, runner: ManagedCommandRunner): Promise<void> => {
		const { requests: visible } = await requests.list();
		const pending = visible.filter((request) => request.to === to && request.kind === GITHUB_REQUEST && request.outcome.state === "pending");
		await answerGitHubRequests(requests, pending, runner, policy);
	};
	const answer: GitHubAnswerer["answer"] = (requests, runner) => {
		const next = answering.then(() => answerPending(requests, runner));
		answering = next.catch(() => undefined);
		return next;
	};
	return {
		answer,
		watch: async (requests, runner, signal) => {
			while (!signal.aborted) {
				await answer(requests, runner).catch((error: unknown) => io.warn(`[prs] GitHub requests could not be answered: ${error instanceof Error ? error.message : String(error)}`));
				await io.wait(POLL_MS, signal).catch(() => undefined);
			}
		},
	};
};
