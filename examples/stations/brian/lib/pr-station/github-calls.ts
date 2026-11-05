import { isRecord } from "../decode";
import { messageOf } from "../errors";
import type { ManagedCommandOptions, ManagedCommandRunner } from "../managed-command";
import { Refusal } from "../refusal";

export class Refused extends Refusal {}

export type Repository = { owner: string; name: string; full: string };
export type CallKind = "read" | "write";

export const field = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), value);
export const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
export const count = (value: unknown): number => (typeof value === "number" ? value : 0);
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const graphqlArgv = (query: string, strings: Record<string, string | undefined>, numbers: Record<string, number>): string[] => [
	"gh", "api", "graphql", "-f", `query=${query}`,
	...Object.entries(strings).flatMap(([key, value]) => (value === undefined ? [] : ["-f", `${key}=${value}`])),
	...Object.entries(numbers).flatMap(([key, value]) => ["-F", `${key}=${value}`]),
];

const RATE_LIMITED = /rate limit/i;
const TRANSIENT = /timed out|\b(502|503|504)\b|Bad Gateway|Service Unavailable|Gateway Time-?out|unexpected EOF|connection reset|i\/o timeout|TLS handshake timeout|dial tcp|no such host|temporarily unavailable|Something went wrong while executing your query/i;
export const isUnanswered = (said: string): boolean => TRANSIENT.test(said);
const SIGNED_OUT = /gh auth login|Bad credentials|HTTP 401|not logged in|authentication required|requires authentication/i;
const NO_PR = /Could not resolve to a PullRequest/i;
const NO_REPOSITORY = /Could not resolve to a Repository/i;
export const NOT_FOUND = /Not Found|HTTP 404/i;
const SPAWN = /ENOENT|EACCES|posix_spawn|spawn|executable/i;

const DONE: Readonly<Record<CallKind, string>> = { read: "read", write: "changed" };

export const githubCalls = ({ runner, repository, managed, source, kind }: { runner: ManagedCommandRunner; repository: string; managed: readonly string[]; source: string; kind: CallKind }) => {
	const repositories = [...new Set([repository, ...managed])];
	const managedLine = `The repositories this station manages: ${repositories.join(", ")}.`;
	const done = DONE[kind];

	const repositoryOf = (repo: string | undefined): Repository => {
		const full = repo ?? repository;
		const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(full);
		if (match === null || !repositories.includes(full)) throw new Refused(`${JSON.stringify(full)} is not a repository this station manages. ${managedLine} Pass one of them as repo, or leave repo out for ${repository}.`);
		return { owner: match[1]!, name: match[2]!, full };
	};

	const firstLine = (said: string): string => said.split("\n")[0]!.replace(/^gh exited with status \d+\.\s*/, "").slice(0, 200);

	const plainly = (error: unknown, about: string): Error => {
		if (error instanceof Refused) return error;
		const said = messageOf(error);
		if (RATE_LIMITED.test(said) || /resting/i.test(said)) {
			const until = /until ([^.]+)\./.exec(said)?.[1];
			return new Refused(`GitHub's rate limit is spent, so ${about} was not ${done}. ${until === undefined ? "Retry in a few minutes." : `Retry after ${until}.`}`);
		}
		if (SIGNED_OUT.test(said)) return new Refused(`gh is not signed in on the machine Fixers and Reviewers run on, so ${about} was not ${done}. Ask the person to run \`gh auth login\` there, then retry.`);
		if (NO_REPOSITORY.test(said)) return new Refused(`GitHub has no repository by that name, so ${about} was not ${done}. ${managedLine}`);
		if (NO_PR.test(said) || NOT_FOUND.test(said)) return new Refused(`GitHub found no ${about}. Check the pull request number; actions.fixers.find lists the pull requests there. ${managedLine}`);
		if (TRANSIENT.test(said)) {
			return new Refused(kind === "read"
				? `GitHub did not answer for ${about}, even after the station tried again. It is safe to retry this read.`
				: `GitHub did not answer for ${about}, so the station cannot tell whether it changed. Read it with actions.fixers.view to see whether it changed, and call again only if it did not.`);
		}
		if (SPAWN.test(said)) return new Refused(`gh could not start on the machine Fixers and Reviewers run on, so ${about} was not ${done}. Check that gh is installed there; then it is safe to retry.`);
		return new Refused(kind === "read"
			? `GitHub refused to read ${about}: ${firstLine(said)} Check the inputs; it is safe to retry.`
			: `GitHub refused to change ${about}: ${firstLine(said)} Fix what GitHub named in the inputs, then call again.`);
	};

	const run = async (argv: string[], keep: Pick<ManagedCommandOptions, "keepTail"> = {}) => {
		try { return await runner.run(argv, { ...keep, source }); }
		catch (error) { return error instanceof Error ? error : new Error(messageOf(error)); }
	};

	const call = async (argv: string[], about: string): Promise<string> => {
		const result = await run(argv);
		if (result instanceof Error) throw plainly(result, about);
		if (result.exitCode !== 0) throw plainly(new Error(`${result.stderr}\n${result.stdout}`), about);
		return result.stdout;
	};

	const parsed = (out: string, about: string): unknown => {
		let answer: unknown;
		try { answer = JSON.parse(out); }
		catch { throw new Refused(`GitHub's answer for ${about} was not readable. It is safe to retry.`); }
		const errors = list(field(answer, "errors"));
		if (errors.length > 0) throw plainly(new Error(errors.map((error) => text(field(error, "message")) ?? "unknown").join("; ")), about);
		return answer;
	};

	const json = async (argv: string[], about: string): Promise<unknown> => parsed(await call(argv, about), about);

	const guarded = <I, O>(act: (input: I) => Promise<O>) => async (input: I): Promise<O> => {
		try { return await act(input); }
		catch (error) { throw plainly(error, "the pull request"); }
	};

	return { repositories, repositoryOf, plainly, run, call, parsed, json, guarded };
};
