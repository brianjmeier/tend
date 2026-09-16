// prs-babysit.ts — a Worker that opened the PR hands its session to the PRs context: a `babysit` request in PRs' inbox (requests), never an agent's to see. Shared by Workers (the hand) and PRs (the catch).

import { createPrBabysitting, type Advance, type Babysitter, type Handoff } from "./pr-babysitting";
import { createManagedCommandRunner, runChecked, type ManagedCommandHost } from "./managed-command";
import { requests } from "./requests";
import { createWorkerRoster, defaultRosterRoot, type WorkerRoster } from "./worker-roster";
import type { Settings } from "./prs-settings";

type Context = { sessions: readonly { id: string }[] };
/** Who stands where: this context's id, and the PRs context's — the inbox the handoff goes to. */
export type Contexts = { me: string; prs: string };

/** The handed-over session joins the PRs roster, so the store's roster read sees it. */
export const registerBabysitter = (roster: WorkerRoster, item: Handoff) =>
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
	});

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

/** The handoff as one context works it: a Worker's request into PRs' inbox, and this context's part of every tick — the source compacts and moves, PRs binds the watch. */
export const babysittingOf = (settings: Settings, contexts: Contexts) => {
	const handoff = createPrBabysitting(requests(contexts.prs));
	let lastReported = new Map<number, string>();
	return {
		request: (tend: ManagedCommandHost, ctx: Context, prNumber: number, babysitter: string) => {
			if (!ctx.sessions.some((session) => session.id === babysitter)) throw new Error("The babysitting session must belong to this context.");
			return handoff.request({
				pr: prNumber, sessionId: babysitter, source: contexts.me,
				prepare: async () => {
					const parsed = JSON.parse(await runChecked(createManagedCommandRunner(tend), ["gh", "pr", "view", String(prNumber), "--repo", `${settings.owner}/${settings.repo}`, "--json", "number,headRefName,author,state"])) as { number: number; headRefName: string; author: { login: string }; state: string };
					if (parsed.author.login.toLowerCase() !== settings.me.toLowerCase()) throw new Error("Babysit is only available for your authored PRs.");
					if (parsed.state !== "OPEN") throw new Error(`Pull request #${prNumber} is ${parsed.state.toLowerCase()}.`);
					return babysitterOf(tend, babysitter, settings, { ...parsed, author: parsed.author.login }, contexts.me);
				},
			});
		},
		advance: async (input: Omit<Advance, "contextId" | "destination">) => {
			const reported = await handoff.advance({ ...input, contextId: contexts.me, destination: contexts.prs });
			const standing = new Map(reported.map((item) => [item.pr, item.error]));
			for (const [pr, error] of standing) if (lastReported.get(pr) !== error) console.error(`[${contexts.me}] babysit #${pr}: ${error}`);
			lastReported = standing;
		},
	};
};
