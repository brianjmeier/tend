/**
 * The one paragraph every PR lane carries about handing work off.
 *
 * A review, a fix, or Brian's own hand on a PR keeps surfacing tasks that
 * are not the PR's: those go to Workers as frontline peers, through the
 * `delegate` action Workers serves to every context's agents. The brief
 * says how, once, with the facts filled in — the lane never has to guess
 * the repository or the branch a fresh clone should start from.
 */
export const handoffBrief = (input: {
	/** The managed repository name Workers knows: monorepo, ai-sharing… */
	repository: string;
	/** This PR's head branch — where the new worker's clone starts; absent
	 *  when the feed did not carry it (the lane names its checkout's branch). */
	branch: string | undefined;
}): string =>
	[
		"Handing work off: when something comes up that is its own task rather than this PR's, delegate it —",
		`call \`actions.workers.delegate\` with role "frontline", the goal in your own words, and workspace { mode: "isolated", repository: "${input.repository}", branch: ${input.branch === undefined ? "<the branch checked out here>" : `"${input.branch}"`} }.`,
		"That worker is a peer in Workers, not your child: it does not report to you, and you stay on this PR.",
	].join(" ");

/** The managed repository name for a GitHub `owner/name` — the short name
 *  when Tend manages it, the monorepo otherwise (the lanes' default). */
export const managedRepositoryNameOf = (
	repository: string,
	managed: readonly string[],
): string => {
	const name = repository.split("/").pop() ?? repository;
	return managed.includes(name) ? name : "monorepo";
};
