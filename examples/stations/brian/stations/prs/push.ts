export type Run = (argv: readonly string[]) => Promise<string>;

export type Prepared = { checkout: string; local: string; branch: string; remoteHead: string };

/** Pushes the commit a held fix prepared, exactly as held: the fixer's clone
 *  must be clean and still at that commit, and the branch on GitHub still
 *  where it was when the fix was held. */
export const pushPrepared = async (run: Run, prepared: Prepared): Promise<void> => {
	const git = (...args: string[]) => run(["git", "-C", prepared.checkout, ...args]);
	if ((await git("status", "--porcelain")).trim() !== "") throw new Error("the fixer's clone has uncommitted changes");
	if ((await git("rev-parse", "HEAD")).trim() !== prepared.local) throw new Error("the fixer's clone is no longer at the prepared commit");
	await git("push", `--force-with-lease=refs/heads/${prepared.branch}:${prepared.remoteHead}`, "origin", `${prepared.local}:refs/heads/${prepared.branch}`);
};
