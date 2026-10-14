import type { Run } from "./push";

export type SquashTarget = { readonly branch: string; readonly base: string; readonly title: string };
export type Squashed = { readonly kind: "squashed"; readonly head: string } | { readonly kind: "conflict" };

const messageOf = (number: number, target: SquashTarget, subjects: readonly string[]): string =>
	[`${target.title} (#${number})`, subjects.map((subject) => `* ${subject}`).join("\n")].join("\n\n");

export const squashBranch = async (run: Run, checkout: string, number: number, target: SquashTarget): Promise<Squashed> => {
	const git = (...args: string[]) => run(["git", "-C", checkout, ...args]);
	const base = `refs/remotes/origin/${target.base}`;
	const branch = `refs/remotes/origin/${target.branch}`;
	await git("rebase", "--abort").catch(() => "");
	await git("fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${target.base}:${base}`, `+refs/heads/${target.branch}:${branch}`);
	const leased = (await git("rev-parse", branch)).trim();
	await git("checkout", "--quiet", "--force", "--detach", leased);
	try {
		await git("rebase", "--quiet", base);
	} catch (error) {
		const unmerged = (await git("diff", "--name-only", "--diff-filter=U")).trim();
		await git("rebase", "--abort");
		if (unmerged === "") throw error;
		return { kind: "conflict" };
	}
	const subjects = (await git("log", "--reverse", "--format=%s", `${base}..HEAD`)).split("\n").filter((subject) => subject !== "");
	if (subjects.length === 0) throw new Error(`${target.branch} has no commits on top of ${target.base} to squash`);
	await git("reset", "--quiet", "--soft", base);
	await git("commit", "--quiet", "--no-verify", "-m", messageOf(number, target, subjects));
	const head = (await git("rev-parse", "HEAD")).trim();
	await git("push", "--quiet", `--force-with-lease=refs/heads/${target.branch}:${leased}`, "origin", `${head}:refs/heads/${target.branch}`);
	return { kind: "squashed", head };
};
