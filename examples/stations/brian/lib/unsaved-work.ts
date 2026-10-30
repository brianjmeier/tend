import { runChecked, type ManagedCommandRunner } from "./managed-command";

/** A session's own clone, and the heads GitHub is known to hold for it, such as its PR's head. */
export type Clone = { readonly cwd: string; readonly heads: readonly string[] };

const SOURCE = "session-retirement";

export const UNREADABLE_CLONE = "a clone Tend could not read";

const DEEPEN_BY = "200";

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

type Ref = { readonly name: string; readonly tip: string };

const refsOf = (listing: string): Ref[] =>
	listing.split("\n").filter((line) => line !== "").map((line) => {
		const [name = "", tip = ""] = line.split(" ");
		return { name, tip };
	});

const LOCAL = "refs/heads/";

type Tip = { readonly name: string; readonly tip: string };

/** What a clone holds that is not on GitHub, or null when everything is.
 *  Each local branch tip, and a detached HEAD, must be reachable from a tip
 *  GitHub holds or a known head (a PR's last head stays on GitHub after its
 *  branch is deleted). A shallow clone is read deeper once before a tip
 *  counts as unreachable. A git that cannot answer counts as unsaved. */
export const unsavedWorkIn = async (runner: ManagedCommandRunner, clone: Clone): Promise<string | null> => {
	const git = (argv: readonly string[]) => runner.run(["git", "-C", clone.cwd, ...argv], { source: SOURCE });
	const read = async (argv: readonly string[]) => (await runChecked(runner, ["git", "-C", clone.cwd, ...argv], { source: SOURCE })).trim();
	const isPresent = async (oid: string) => (await git(["cat-file", "-e", `${oid}^{commit}`])).exitCode === 0;
	try {
		const changed = (await read(["status", "--porcelain=v1", "-z", "--untracked-files=all"])).split("\0").filter((line) => line !== "");
		if (changed.length > 0) return counted(changed.length, "uncommitted file", "uncommitted files");
		const refs = refsOf(await read(["for-each-ref", "--format=%(refname) %(objectname)"]));
		if (refs.some((ref) => ref.name === "refs/stash")) return "a stash";
		for (const head of clone.heads) if (!(await isPresent(head))) await git(["fetch", "-q", "origin", head]);
		const present = await Promise.all(clone.heads.map(async (head) => ((await isPresent(head)) ? [head] : [])));
		const held = [...new Set([...refs.filter((ref) => ref.name.startsWith("refs/remotes/")).map((ref) => ref.tip), ...present.flat()])];
		const branches: Tip[] = refs.filter((ref) => ref.name.startsWith(LOCAL)).map((ref) => ({ name: ref.name.slice(LOCAL.length), tip: ref.tip }));
		const head = await read(["rev-parse", "HEAD"]);
		const tips: Tip[] = branches.some((branch) => branch.tip === head) ? branches : [...branches, { name: "a detached HEAD", tip: head }];
		const unreached = async (tip: Tip): Promise<boolean> => !held.includes(tip.tip) && (await read(["rev-list", "--count", tip.tip, ...held.map((oid) => `^${oid}`)])) !== "0";
		const unreachedTips = async (): Promise<Tip[]> => (await Promise.all(tips.map(async (tip) => ((await unreached(tip)) ? [tip] : [])))).flat();
		const first = await unreachedTips();
		const isShallow = first.length > 0 && (await read(["rev-parse", "--is-shallow-repository"])) === "true";
		if (isShallow) await read(["fetch", "-q", `--deepen=${DEEPEN_BY}`, "origin"]);
		const unpushed = isShallow ? await unreachedTips() : first;
		return unpushed.length === 0 ? null : `commits not on GitHub on ${unpushed.map((tip) => tip.name).join(", ")}`;
	} catch {
		return UNREADABLE_CLONE;
	}
};
