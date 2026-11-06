import { messageOf } from "../errors";
import { linesOf } from "../text";

export type Run = (argv: readonly string[]) => Promise<string>;

/** The prepared commit is not pushable as held: the fixer's to fix. */
export class PushRefused extends Error {}
/** `git push` itself failed: the station's to retry. */
export class PushFailed extends Error {}

/** `remote` is the PR repository's own URL; `rebases` is true only in a rebase round, the one round whose commit may leave the branch's head behind. */
export type Prepared = { checkout: string; local: string; branch: string; remoteHead: string; remote: string; rebases: boolean };

/** The clone belongs to an agent: none of its config or environment may run a
 *  command or pick the destination when the station runs git in it. */
const UNSET = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_CONFIG", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_EXEC_PATH", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_PROXY_COMMAND", "GIT_ASKPASS", "SSH_ASKPASS", "GIT_EXTERNAL_DIFF"];
const HARDENED = ["core.hooksPath=/dev/null", "core.fsmonitor=", "core.sshCommand=ssh", "core.askPass=", "core.gitProxy=", "protocol.ext.allow=never"];

/** Pushes the commit a held fix prepared, exactly as held: the fixer's clone
 *  must be clean and still at that commit, the branch on GitHub still where it
 *  was when the fix was held, and, outside a rebase, the commit built on it. */
export const pushPrepared = async (run: Run, prepared: Prepared): Promise<void> => {
	const git = (...args: string[]) => run(["env", ...UNSET.flatMap((name) => ["-u", name]), "git", ...HARDENED.flatMap((setting) => ["-c", setting]), "-C", prepared.checkout, ...args]);
	if ((await git("status", "--porcelain")).trim() !== "") throw new PushRefused("the fixer's clone has uncommitted changes");
	if ((await git("rev-parse", "HEAD")).trim() !== prepared.local) throw new PushRefused("the fixer's clone is no longer at the prepared commit");
	const buildsOnHead = await git("merge-base", "--is-ancestor", prepared.remoteHead, prepared.local).then(() => true, () => false);
	if (!prepared.rebases && !buildsOnHead) throw new PushRefused(`the prepared commit does not build on the branch's head ${prepared.remoteHead.slice(0, 7)}`);
	try { await git("push", `--force-with-lease=refs/heads/${prepared.branch}:${prepared.remoteHead}`, prepared.remote, `${prepared.local}:refs/heads/${prepared.branch}`); }
	catch (error) { throw new PushFailed(`git push failed: ${linesOf(messageOf(error)).at(-1) ?? "with no word from git"}`); }
};
