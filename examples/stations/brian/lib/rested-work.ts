import { omit } from "./decode";
import { messageOf } from "./errors";
import { currentBranch, trackingRef } from "./git-branch";
import { createLeadPage, escaped, type LeadPageIo, type LeadPageTend } from "./lead-page";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import { githubNameOf, isManagedRepository, type ManagedRepositories } from "./managed-repositories";
import { PR_REF_KIND } from "./projects";
import { launchOf, type RestedWork, type RosterEntry } from "./roster-entry";
import { UNREADABLE_CLONE, unsavedWorkIn } from "./unsaved-work";
import { laneAtRest } from "./worker-projection";
import type { Seen, WorkerSession, WorkerTend } from "./worker-tend";

/** How long a flagged checkout waits before it is read again while its Worker stays at rest. */
export const RESTED_WORK_RECHECK_MS = 10 * 60_000;

export const RESTED_WORK_BOARD = "rested-work";
export const RESTED_WORK_PAGE = "rested-work";
const RESTED_WORK_BOARD_NAME = "Rested with work outside a PR";

type Checkout = { cwd: string; repository: string; branch: string };

type RestedRoster = { patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void> };

const checkoutOf = (entry: RosterEntry): Checkout | null =>
	entry.workspace?.mode === "isolated" || entry.workspace?.mode === "inherited" ? entry.workspace : null;

const MAKES_NO_PR = /^\s*(research|review)\b/i;

/** A Worker whose brief makes no PR of its own: research, a review, or work on a PR it was handed. */
const makesNoPr = (entry: RosterEntry): boolean =>
	MAKES_NO_PR.test(entry.goal) || (launchOf(entry)?.refs ?? []).some((ref) => ref.kind === PR_REF_KIND);

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const pushedWithoutPr = async (runner: ManagedCommandRunner, catalog: ManagedRepositories, checkout: Checkout): Promise<string | null> => {
	if (!isManagedRepository(checkout.repository, catalog)) return null;
	try {
		const branch = await currentBranch(runner, checkout.cwd);
		if (branch === null || branch === checkout.branch) return null;
		const ahead = Number((await runChecked(runner, ["git", "-C", checkout.cwd, "rev-list", "--count", `${trackingRef(checkout.branch)}..${trackingRef(branch)}`])).trim());
		if (!Number.isSafeInteger(ahead) || ahead === 0) return null;
		const open: unknown = JSON.parse(await runChecked(runner, ["gh", "pr", "list", "--repo", githubNameOf(checkout.repository, catalog), "--head", branch, "--state", "open", "--json", "number"]));
		return Array.isArray(open) && open.length === 0 ? `${counted(ahead, "pushed commit", "pushed commits")} on ${branch} and no PR` : null;
	} catch {
		return null;
	}
};

/** What a resting Worker's checkout holds outside a PR, or null: uncommitted
 *  or untracked files, commits on no remote, or its branch pushed ahead of its
 *  base with no open PR, unless its brief makes no PR. A checkout that cannot
 *  be read holds nothing here. */
export const restedWorkIn = async (runner: ManagedCommandRunner, catalog: ManagedRepositories, entry: RosterEntry): Promise<string | null> => {
	const checkout = checkoutOf(entry);
	if (checkout === null) return null;
	const unsaved = await unsavedWorkIn(runner, { cwd: checkout.cwd, heads: [] });
	if (unsaved === UNREADABLE_CLONE) return null;
	if (unsaved !== null) return unsaved;
	return makesNoPr(entry) ? null : pushedWithoutPr(runner, catalog, checkout);
};

export const wakeNoteOf = (said: string): string =>
	`You rested with ${said}. Open the PR (or commit and push first). If this work should not become a PR, end your turn saying why: your supervisor reads it with your rest.`;

const nextOf = (standing: RestedWork | undefined, said: string, revision: number, isBackfill: boolean): RestedWork => {
	if (standing === undefined) return { revision, said, stage: isBackfill ? "flagged" : "woken", dismissed: false };
	return { revision, said, stage: "flagged", dismissed: standing.stage === "flagged" && standing.dismissed && standing.said === said };
};

const revisionOf = (session: WorkerSession | undefined): number => session?.conversation?.revision ?? 0;

/** Whether a Worker was just woken to finish its work at this rest: it is about to run, not resting. */
export const isWokenAt = (entry: RosterEntry, session: WorkerSession | undefined): boolean =>
	entry.restedWork?.stage === "woken" && entry.restedWork.revision === revisionOf(session);

/** What the Worker's supervisor and lead are told it rested with, once it rested again with it. */
export const flaggedOf = (entry: RosterEntry): string | null => (entry.restedWork?.stage === "flagged" ? entry.restedWork.said : null);

/** Reads each resting Worker's checkout once per rest revision. The first
 *  rest with work outside a PR wakes the Worker once; resting again with it
 *  flags it. The first pass after a reload flags without waking. A flagged
 *  checkout is read again every RESTED_WORK_RECHECK_MS, and a clean read
 *  clears it. */
export const createRestedWork = ({ roster, catalog, now }: { roster: RestedRoster; catalog: ManagedRepositories; now: () => string }) => {
	const cleanAt = new Map<string, number>();
	const readAt = new Map<string, number>();
	let isBackfill = true;

	const isFresh = (entry: RosterEntry, revision: number, at: number): boolean => {
		if (cleanAt.get(entry.slot) === revision) return true;
		const standing = entry.restedWork;
		if (standing === undefined || standing.revision !== revision) return false;
		return standing.stage === "woken" || at - (readAt.get(entry.slot) ?? 0) < RESTED_WORK_RECHECK_MS;
	};

	const one = async (tend: Pick<WorkerTend, "sessions">, runner: ManagedCommandRunner, entry: RosterEntry & { sessionId: string }, revision: number, at: number): Promise<void> => {
		readAt.set(entry.slot, at);
		const said = await restedWorkIn(runner, catalog, entry);
		const id = entry.sessionId;
		if (said === null) {
			cleanAt.set(entry.slot, revision);
			if (entry.restedWork !== undefined) await roster.patch(entry.slot, (current) => (current.sessionId === id ? omit(current, "restedWork") : current));
			return;
		}
		cleanAt.delete(entry.slot);
		const next = nextOf(entry.restedWork, said, revision, isBackfill);
		if (next.stage === "woken") await tend.sessions.send({ id, body: wakeNoteOf(said), delivery: "steer", when: "now", tags: ["rested-work"], requestId: `rested-work-${entry.slot}-${revision}` });
		await roster.patch(entry.slot, (current) => (current.sessionId === id ? { ...current, restedWork: next } : current));
	};

	const pass = async (tend: Pick<WorkerTend, "sessions">, runner: ManagedCommandRunner, sessions: Seen, entries: readonly RosterEntry[]): Promise<string[]> => {
		const at = Date.parse(now());
		const failures: string[] = [];
		for (const entry of entries) {
			const sessionId = entry.sessionId;
			if (entry.archived === true || sessionId === undefined || checkoutOf(entry) === null) continue;
			const session = sessions.get(sessionId);
			if (!laneAtRest(session)) continue;
			const revision = revisionOf(session);
			if (isFresh(entry, revision, at)) continue;
			await one(tend, runner, { ...entry, sessionId }, revision, at).catch((error: unknown) => {
				failures.push(`${entry.slot}: ${messageOf(error)}`);
			});
		}
		isBackfill = false;
		return failures;
	};

	return { pass };
};

/** Brian's word that a flagged Worker's work should stay as it is: its line leaves the lead's board until what it rested with changes. */
export const dismissRestedWork = async (roster: RestedRoster & { entries(): Promise<readonly RosterEntry[]> }, sessionId: string): Promise<boolean> => {
	const entry = (await roster.entries()).find((candidate) => candidate.sessionId === sessionId && candidate.restedWork?.stage === "flagged");
	if (entry === undefined) return false;
	await roster.patch(entry.slot, (current) => (current.sessionId === sessionId && current.restedWork !== undefined ? { ...current, restedWork: { ...current.restedWork, dismissed: true } } : current));
	return true;
};

type BoardSession = Pick<WorkerSession, "id" | "displayName">;

const lineOf = (entry: RosterEntry & { sessionId: string; restedWork: RestedWork }, session: BoardSession): string =>
	`<li><a data-board-session="${escaped(session.id)}" class="tend-chip">Open</a> ${escaped(session.displayName)} · rested with ${escaped(entry.restedWork.said)}</li>`;

const isShown = (entry: RosterEntry): entry is RosterEntry & { sessionId: string; restedWork: RestedWork } =>
	entry.archived !== true && entry.sessionId !== undefined && entry.restedWork?.stage === "flagged" && !entry.restedWork.dismissed;

/** The lead's page: one line per Worker that rested again with work outside a PR, each with an Open press. */
export const createRestedWorkPage = (station: string, io: LeadPageIo) => {
	const keep = createLeadPage({ station, board: RESTED_WORK_BOARD, page: RESTED_WORK_PAGE, name: RESTED_WORK_BOARD_NAME }, io);
	return (tend: LeadPageTend, lead: string | null, entries: readonly RosterEntry[], sessions: readonly BoardSession[]): Promise<void> => {
		const bySession = new Map(sessions.map((session) => [session.id, session]));
		const lines = entries.filter(isShown).flatMap((entry) => {
			const session = bySession.get(entry.sessionId);
			return session === undefined ? [] : [lineOf(entry, session)];
		});
		return keep(tend, lead, lines.length === 0 ? "" : `<h1>Rested with work outside a PR</h1><ul>${lines.join("")}</ul>`);
	};
};
