import type { StationRequest, Tend } from "tend";

import { isRecord } from "./decode";
import { isGitHubRead } from "./github-argv";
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
export type GitHubRequestPolicy = { workers: string; repository: string };

const allowed = (argv: readonly string[], repository: string): boolean => {
	const number = (value: string | undefined) => value !== undefined && /^[1-9][0-9]*$/.test(value);
	if (argv[0] !== "gh" || argv[1] !== "pr") return false;
	if (argv[2] === "list") return argv.length === 11 && argv[3] === "--repo" && argv[4] === repository && argv[5] === "--head" && argv[7] === "--state" && argv[8] === "open" && argv[9] === "--json" && argv[10] === "number,author,headRepositoryOwner";
	if (!number(argv[3])) return false;
	if (argv[2] === "view") return argv.length === 8 && argv[4] === "--repo" && argv[5] === repository && argv[6] === "--json" && argv[7] === "number,headRefName,author,state";
	if (argv[2] === "checks") return (argv.length === 6 && argv[4] === "--json" && argv[5] === "name,state") ||
		(argv.length === 8 && argv[4] === "--repo" && argv[5] === repository && argv[6] === "--json" && argv[7] === "name,state");
	return false;
};

const commandOf = (value: unknown, repository: string): Command | null => {
	if (!isRecord(value) || !Array.isArray(value.argv) || value.argv[0] !== "gh" || !value.argv.every((part) => typeof part === "string")) return null;
	if (!allowed(value.argv as string[], repository)) return null;
	if (value.options !== undefined && (!isRecord(value.options) ||
		(value.options.cwd !== undefined && typeof value.options.cwd !== "string") ||
		(value.options.timeoutMs !== undefined && (typeof value.options.timeoutMs !== "number" || !Number.isSafeInteger(value.options.timeoutMs) || value.options.timeoutMs <= 0)) ||
		(value.options.source !== undefined && typeof value.options.source !== "string") ||
		Object.keys(value.options).some((key) => !["cwd", "timeoutMs", "source"].includes(key)))) return null;
	const argv = value.argv as string[];
	const pinned = argv[2] === "checks" && argv.length === 6
		? ["gh", "pr", "checks", argv[3]!, "--repo", repository, "--json", "name,state"]
		: argv;
	const given = value.options as Command["options"] | undefined;
	const options = given === undefined ? undefined : {
		...(given.timeoutMs === undefined ? {} : { timeoutMs: given.timeoutMs }),
		...(given.source === undefined ? {} : { source: given.source }),
	};
	return { argv: pinned, ...(options === undefined || Object.keys(options).length === 0 ? {} : { options }) };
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
		if (!isGitHubRead(argv)) throw new Error("Workers can ask PRs only for GitHub reads.");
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
			const deadline = io.now() + WAIT_MS;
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
					if (result === null) throw new Error("PRs returned an invalid GitHub command result.");
					return result;
				}
				if (visible.length === 0) throw new Error("The GitHub request disappeared before PRs answered it.");
				if (io.now() >= deadline) throw new Error(`GitHub request ${id} is still pending after 3 minutes; PRs may still answer it.`);
				await io.wait(POLL_MS);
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
			await settleOnce(requests, request.id, { refusal: "Only the Workers station may ask PRs to read GitHub." });
			continue;
		}
		const command = commandOf(request.input, policy.repository);
		if (command === null) {
			await settleOnce(requests, request.id, { refusal: "PRs reads only Workers' allowed GitHub commands." });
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
