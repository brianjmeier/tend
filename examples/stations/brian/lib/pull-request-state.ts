import { isRecord } from "./decode";
import { runChecked, type ManagedCommandRunner } from "./managed-command";

export type PullRequestState = "OPEN" | "MERGED" | "CLOSED";

/** A pull request as GitHub answers it: its state, and its head commit, which GitHub keeps after a merged branch is deleted. */
export type PullRequestRead = { readonly state: PullRequestState; readonly head: string | null };

const PULL_REQUEST_STATES: ReadonlySet<string> = new Set<PullRequestState>(["OPEN", "MERGED", "CLOSED"]);

export const pullRequestOf = async (runner: ManagedCommandRunner, repository: string, ref: string): Promise<PullRequestRead> => {
	const parsed: unknown = JSON.parse(await runChecked(runner, ["gh", "pr", "view", ref, "--repo", repository, "--json", "state,headRefOid"]));
	if (!isRecord(parsed) || typeof parsed.state !== "string" || !PULL_REQUEST_STATES.has(parsed.state)) {
		throw new Error(`GitHub answered pull request ${ref} in ${repository} without a known state.`);
	}
	return { state: parsed.state as PullRequestState, head: typeof parsed.headRefOid === "string" ? parsed.headRefOid : null };
};
