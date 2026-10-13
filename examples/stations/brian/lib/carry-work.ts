import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { messageOf } from "./errors";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import { inside } from "./workspace-metadata";

export type WorkCarrier = {
	/** Copies the work `from` has not committed into `to`; answers whether there was any. */
	into(from: string, to: string): Promise<{ carried: boolean }>;
};

const SOURCE = "workers.carry-work";
const PATCH = "tend-carry-work.patch";

const pathsOf = (stdout: string): string[] =>
	stdout.split("\n").filter((line) => line !== "");

export const createWorkCarrier = (deps: { runner: ManagedCommandRunner }): WorkCarrier => ({
	into: async (from, to) => {
		try {
			const patch = await runChecked(deps.runner, ["git", "-C", from, "diff", "HEAD", "--binary"], { source: SOURCE });
			const untracked = pathsOf(await runChecked(deps.runner, ["git", "-C", from, "ls-files", "--others", "--exclude-standard"], { source: SOURCE }));
			if (patch !== "") {
				const file = join(to, ".git", PATCH);
				try {
					await writeFile(file, patch);
					const already = await deps.runner.run(["git", "-C", to, "apply", "--binary", "--reverse", "--check", file], { source: SOURCE });
					if (already.exitCode !== 0) await runChecked(deps.runner, ["git", "-C", to, "apply", "--binary", file], { source: SOURCE });
				} finally {
					await rm(file, { force: true });
				}
			}
			for (const relative of untracked) {
				const source = inside(from, join(from, relative));
				const destination = inside(to, join(to, relative));
				await mkdir(dirname(destination), { recursive: true });
				await copyFile(source, destination);
			}
			return { carried: patch !== "" || untracked.length > 0 };
		} catch (error) {
			throw new Error(`The work ${from} had not committed would not replay into ${to}: ${messageOf(error)}. Commit or push it, then call database again.`);
		}
	},
});
