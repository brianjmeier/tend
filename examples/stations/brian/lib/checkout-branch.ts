import { isAbsolute, join } from "node:path";

const headBranch = (text: string | null): string | null => /^ref: refs\/heads\/(.+)$/m.exec(text ?? "")?.[1]?.trim() ?? null;

/** The branch a checkout is on, read from its HEAD file (or a worktree's), or null when detached or unreadable. */
export const checkoutBranchOf = async (files: { read(path: string): Promise<string | null> }, cwd: string): Promise<string | null> => {
	const dotGit = join(cwd, ".git");
	const direct = await files.read(join(dotGit, "HEAD"));
	if (direct !== null) return headBranch(direct);
	const pointer = /^gitdir: (.+)$/m.exec((await files.read(dotGit)) ?? "")?.[1]?.trim();
	if (pointer === undefined) return null;
	return headBranch(await files.read(join(isAbsolute(pointer) ? pointer : join(cwd, pointer), "HEAD")));
};
