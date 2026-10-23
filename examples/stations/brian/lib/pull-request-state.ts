import { isRecord } from "./decode";
import { runChecked, type ManagedCommandRunner } from "./managed-command";

export type PullRequestState = "OPEN" | "MERGED" | "CLOSED";

const PULL_REQUEST_STATES: ReadonlySet<string> = new Set<PullRequestState>(["OPEN", "MERGED", "CLOSED"]);

export const pullRequestStateOf = async (runner: ManagedCommandRunner, repository: string, ref: string): Promise<PullRequestState> => {
	const parsed: unknown = JSON.parse(await runChecked(runner, ["gh", "pr", "view", ref, "--repo", repository, "--json", "state"]));
	if (!isRecord(parsed) || typeof parsed.state !== "string" || !PULL_REQUEST_STATES.has(parsed.state)) {
		throw new Error(`GitHub answered pull request ${ref} in ${repository} without a known state.`);
	}
	return parsed.state as PullRequestState;
};
