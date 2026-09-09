import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

import { ensurePrivateDirectory, stateRoot } from "./private-state";
import type { GitHubCommandEvent } from "./github-service";

/**
 * The durable, content-safe record of Tend's GitHub traffic.
 *
 * One UTC-day JSONL file lives under the ordinary private Tend state root.
 * Events contain a callsite, a coarse operation label and a one-way request
 * fingerprint; argv, GraphQL bodies, fields, review text and credentials are
 * deliberately absent. A telemetry write can fail, but it can never fail the
 * GitHub request it was observing.
 */

export type GitHubTelemetry = {
	record(event: GitHubCommandEvent): void;
	/** Wait for records already handed to `record`; used by tests and shutdown tools. */
	flush(): Promise<void>;
};

const STATE_ERROR = "The GitHub telemetry directory must be private Tend state.";

export const githubTelemetryDirectory = (
	environment: Readonly<Record<string, string | undefined>> = process.env,
): string => stateRoot(environment, "github-telemetry");

const telemetryFileName = (at: string): string => {
	const day = at.slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("The GitHub telemetry timestamp is invalid.");
	return `${day}.jsonl`;
};

const ownedByCurrentUser = (uid: number): boolean => {
	const expected = process.getuid?.();
	return expected === undefined || uid === expected;
};

const appendPrivateEvent = async (
	directory: string,
	event: GitHubCommandEvent,
): Promise<void> => {
	const root = await ensurePrivateDirectory(directory, STATE_ERROR);
	const handle = await open(
		join(root, telemetryFileName(event.at)),
		constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW,
		0o600,
	);
	try {
		const info = await handle.stat();
		if (
			!info.isFile() ||
			!ownedByCurrentUser(info.uid) ||
			(info.mode & 0o077) !== 0 ||
			info.nlink !== 1
		) {
			throw new Error(STATE_ERROR);
		}
		await handle.writeFile(`${JSON.stringify(event)}\n`, "utf8");
	} finally {
		await handle.close();
	}
};

export const createGitHubTelemetry = (
	options: {
		environment?: Readonly<Record<string, string | undefined>>;
		reportError?: (message: string) => void;
	} = {},
): GitHubTelemetry => {
	const directory = githubTelemetryDirectory(options.environment ?? process.env);
	const reportError = options.reportError ?? ((message: string) => console.error(message));
	let writes: Promise<void> = Promise.resolve();
	let failureReported = false;

	return {
		record: (event) => {
			writes = writes
				.then(() => appendPrivateEvent(directory, event))
				.then(() => {
					failureReported = false;
				})
				.catch((error: unknown) => {
					if (!failureReported) {
						reportError(
							`[tend.github-telemetry] ${
								error instanceof Error ? error.message : String(error)
							}`,
						);
						failureReported = true;
					}
				});
		},
		flush: () => writes,
	};
};
