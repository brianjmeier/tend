// babysit.ts — a Worker that opened the PR hands its session to the PRs context. Imports lanes (Settings) and Tend's lib.

import { createPrBabysitting, type Babysitter } from "./lib/pr-babysitting";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost } from "./lib/managed-command";
import { createWorkerRoster, defaultRosterRoot, type WorkerRoster } from "./lib/worker-roster";
import type { Settings } from "./lanes";

type Caller = { kind: "user" } | { kind: "agent"; sessionId: string };
type Context = { sessions: readonly { id: string }[] };

const handoffs = (settings: Settings) => `${settings.statePath}.handoffs`;

export const babysittingOf = (settings: Settings) => {
	const handoff = createPrBabysitting(handoffs(settings));
	return {
		...handoff,
		/** The handed-over session joins the PRs roster, so the store's roster read sees it. */
		register: (roster: WorkerRoster, item: Babysitter & { pr: number }) =>
			roster.mutate((entries) => {
				const existing = entries.find((entry) => entry.sessionId === item.sessionId);
				if (existing !== undefined) return { entries, result: undefined };
				return {
					entries: [...entries, {
						slot: item.slot, sessionId: item.sessionId, role: "frontline", supervisor: null, root: item.slot,
						origin: { kind: "context", contextId: "prs", goal: `Babysit PR #${item.pr}` },
						goal: `Babysit PR #${item.pr}`, workspace: { mode: "shared", cwd: item.checkout },
					}],
					result: undefined,
				};
			}),
	};
};

/** The calling Worker's checkout, and that it stands on this PR's branch in this repository. */
const babysitterOf = async (tend: ManagedCommandHost, sessionId: string, settings: Settings, pr: { number: number; headRefName: string; author: string; state: string }, source: string): Promise<Babysitter> => {
	const roots = [defaultRosterRoot(process.env, source), defaultRosterRoot(process.env, "prs")];
	const entries = (await Promise.all(roots.map((root) => createWorkerRoster({ root }).entries()))).flat();
	const entry = entries.find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true);
	if (entry?.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("Babysitting requires a recorded Worker checkout for the calling session.");
	const checkout = entry.workspace.cwd;
	const runner = createManagedCommandRunner(tend);
	const branch = (await runChecked(runner, ["git", "-C", checkout, "branch", "--show-current"])).trim();
	if (branch !== pr.headRefName) throw new Error("The calling Worker's checkout must be on this PR's head branch.");
	return { sessionId, slot: entry.slot, checkout, checkoutOwner: "workers" };
};

export const requestWorkerPrBabysitting = async (tend: ManagedCommandHost, ctx: Context, prNumber: number, caller: Caller, settings: Settings, source: string) => {
	if (caller.kind !== "agent") throw new Error("Babysit requires the calling Worker session.");
	if (!ctx.sessions.some((session) => session.id === caller.sessionId)) throw new Error("The calling session must belong to this context.");
	return createPrBabysitting(handoffs(settings)).request({
		pr: prNumber, sessionId: caller.sessionId, source,
		prepare: async () => {
			const parsed = JSON.parse(await runChecked(createManagedCommandRunner(tend), ["gh", "pr", "view", String(prNumber), "--repo", `${settings.owner}/${settings.repo}`, "--json", "number,headRefName,author,state"])) as { number: number; headRefName: string; author: { login: string }; state: string };
			if (parsed.author.login.toLowerCase() !== settings.me.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
			if (parsed.state !== "OPEN") throw new Error(`Pull request #${prNumber} is ${parsed.state.toLowerCase()}.`);
			return babysitterOf(tend, caller.sessionId, settings, { ...parsed, author: parsed.author.login }, source);
		},
	});
};

export const workerPrBabysitting = (settings: Settings) => createPrBabysitting(handoffs(settings));
