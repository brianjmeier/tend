import { runChecked, type ManagedCommandRunner } from "./managed-command";

export const trackingRef = (branch: string): string => `refs/remotes/origin/${branch}`;

export const currentBranch = async (runner: ManagedCommandRunner, cwd: string): Promise<string | null> => {
	const branch = (await runChecked(runner, ["git", "-C", cwd, "branch", "--show-current"])).trim();
	return branch === "" ? null : branch;
};
