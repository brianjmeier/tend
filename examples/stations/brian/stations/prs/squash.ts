import type { Run } from "./push";

export type SquashTarget = { readonly branch: string; readonly base: string; readonly title: string; readonly body: string };
export type Squashed = { readonly kind: "squashed"; readonly head: string } | { readonly kind: "conflict" };
export type SquashRuns = { readonly local: Run; readonly remote: Run };

const linesOf = (text: string): string[] => text.split("\n").map((line) => line.trim()).filter((line) => line !== "");

const messageOf = (number: number, target: SquashTarget, coAuthors: readonly string[]): string =>
	[`${target.title} (#${number})`, target.body.trim(), coAuthors.join("\n")].filter((part) => part !== "").join("\n\n");

export const squashBranch = async (runs: SquashRuns, checkout: string, number: number, target: SquashTarget): Promise<Squashed> => {
	const git = (...args: string[]) => runs.local(["git", "-C", checkout, ...args]);
	const remote = (...args: string[]) => runs.remote(["git", "-C", checkout, ...args]);
	const base = `refs/remotes/origin/${target.base}`;
	const branch = `refs/remotes/origin/${target.branch}`;
	await git("rebase", "--abort").catch(() => "");
	await remote("fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${target.base}:${base}`, `+refs/heads/${target.branch}:${branch}`);
	const leased = (await git("rev-parse", branch)).trim();
	await git("checkout", "--quiet", "--force", "--detach", leased);
	const forkPoint = (await git("merge-base", "HEAD", base)).trim();
	const own = linesOf(await git("log", "--format=%H", `${forkPoint}..HEAD`));
	if (own.length === 0) throw new Error(`${target.branch} has no commits on top of ${target.base} to squash`);
	const coAuthors = [...new Set(linesOf(await git("log", "--reverse", "--format=%(trailers:key=Co-Authored-By,unfold)", `${forkPoint}..HEAD`)))];
	await git("reset", "--quiet", "--soft", forkPoint);
	await git("commit", "--quiet", "--no-verify", "-m", messageOf(number, target, coAuthors));
	try {
		await git("rebase", "--quiet", base);
	} catch (error) {
		const unmerged = (await git("diff", "--name-only", "--diff-filter=U")).trim();
		await git("rebase", "--abort");
		if (unmerged === "") throw error;
		return { kind: "conflict" };
	}
	const head = (await git("rev-parse", "HEAD")).trim();
	if (head === (await git("rev-parse", base)).trim()) throw new Error(`${target.branch}'s changes are already on ${target.base}; there is nothing left to squash`);
	await remote("push", "--quiet", `--force-with-lease=refs/heads/${target.branch}:${leased}`, "origin", `${head}:refs/heads/${target.branch}`);
	return { kind: "squashed", head };
};
