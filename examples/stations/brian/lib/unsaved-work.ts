import { messageOf } from "./errors";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import { trackingRef } from "./git-branch";

/** A session's own clone, and the heads GitHub is known to hold for it, such as its PR's head. */
export type Clone = { readonly cwd: string; readonly heads: readonly string[] };

const SOURCE = "session-retirement";

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

type Ref = { readonly name: string; readonly tip: string };

const refsOf = (listing: string): Ref[] =>
	listing.split("\n").filter((line) => line !== "").map((line) => {
		const [name = "", tip = ""] = line.split(" ");
		return { name, tip };
	});

const LOCAL = "refs/heads/";

/** What a clone holds that is not on GitHub, or null when everything is.
 *  Each local branch tip must be a tip GitHub holds, a known head, or an
 *  ancestor of its own remote branch: a shallow clone cannot answer
 *  `--not --remotes` honestly. A git that cannot answer counts as unsaved. */
export const unsavedWorkIn = async (runner: ManagedCommandRunner, clone: Clone): Promise<string | null> => {
	const git = (argv: readonly string[]) => runner.run(["git", "-C", clone.cwd, ...argv], { source: SOURCE });
	const read = (argv: readonly string[]) => runChecked(runner, ["git", "-C", clone.cwd, ...argv], { source: SOURCE });
	try {
		const changed = (await read(["status", "--porcelain=v1", "-z", "--untracked-files=all"])).split("\0").filter((line) => line !== "");
		if (changed.length > 0) return counted(changed.length, "uncommitted file", "uncommitted files");
		const refs = refsOf(await read(["for-each-ref", "--format=%(refname) %(objectname)"]));
		if (refs.some((ref) => ref.name === "refs/stash")) return "a stash";
		const onGitHub = new Set([...refs.filter((ref) => ref.name.startsWith("refs/remotes/")).map((ref) => ref.tip), ...clone.heads]);
		const unpushed: string[] = [];
		for (const branch of refs.filter((ref) => ref.name.startsWith(LOCAL) && !onGitHub.has(ref.tip))) {
			const name = branch.name.slice(LOCAL.length);
			const remote = refs.find((ref) => ref.name === trackingRef(name));
			const isAncestor = remote !== undefined && (await git(["merge-base", "--is-ancestor", branch.tip, remote.tip])).exitCode === 0;
			if (!isAncestor) unpushed.push(name);
		}
		const head = (await read(["rev-parse", "HEAD"])).trim();
		const isHeadHeld = onGitHub.has(head) || refs.some((ref) => ref.name.startsWith(LOCAL) && ref.tip === head);
		if (unpushed.length > 0) return `commits not on GitHub on ${unpushed.join(", ")}`;
		return isHeadHeld ? null : "commits on a detached HEAD";
	} catch (error) {
		return `a clone Tend could not read (${messageOf(error)})`;
	}
};
