import type { AgentChoice, AgentLaunchPreview, ConversationTranscriptRow } from "tend";
import { boundedDisplayName } from "./display-name";
import { validGoal } from "./delegation-admission";
import { parseModelRoute } from "./model-route";
import { draftLaunchPreview, type WorkerLaunch } from "./roster-entry";
import { isOpenDraft, isSpoken } from "./draft-session";
import { quietly } from "./errors";
import { inSeries } from "./in-series";
import { wordsOf } from "./lead";
import { goalTitle } from "./text";
import { slotFromDisplayName, workerIdentity } from "./worker-identity";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { WorkerSession, WorkerStation } from "./worker-tend";

export const DRAFT_GOAL = "New worker";

const LOCK_RETRY_MS = [1_000, 4_000, 15_000] as const;

type LockWait = (ms: number, signal: AbortSignal) => Promise<void>;

export interface DraftTend {
	sessions: {
		delete(id: string): Promise<void>;
		rest(id: string): Promise<void>;
		revive(id: string, options: { then: "words" }): Promise<unknown>;
		show(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		transcript(input: { id: string }): Promise<{ items: readonly ConversationTranscriptRow[] }>;
	};
}

const isDraftEntry = (entry: RosterEntry): boolean => entry.provisional === true;
const isSpentDraft = (entry: RosterEntry): boolean => isDraftEntry(entry) && entry.launchFailure !== undefined;

const acceptedChoiceOf = (launch: WorkerLaunch | undefined): AgentChoice | undefined => {
	if (launch?.program === undefined) return undefined;
	return {
		program: launch.program,
		...(launch.model === undefined ? {} : { model: parseModelRoute(launch.model) ?? { modelId: launch.model } }),
		...(launch.thinkingLevel === undefined ? {} : { effort: launch.thinkingLevel }),
		...(launch.account === undefined ? {} : { account: launch.account }),
	};
};

export const createWorkerDrafts = ({
	roster,
	discardPending,
}: {
	roster: WorkerRoster;
	discardPending(tend: DraftTend, slot: string): Promise<void>;
}) => {
	const draftOf = async (sessionId: string): Promise<RosterEntry | undefined> =>
		(await roster.entries()).find((entry) => isDraftEntry(entry) && entry.sessionId === sessionId);

	const sessionOf = (ctx: WorkerStation, entry: RosterEntry): WorkerSession | undefined =>
		entry.sessionId === undefined ? undefined : ctx.sessions.find((session) => session.id === entry.sessionId);

	const reopen = async (tend: DraftTend, ctx: WorkerStation): Promise<{ slot: string; sessionId?: string; agentChoice?: AgentChoice; launchPreview?: AgentLaunchPreview } | undefined> => {
		const drafts = (await roster.entries()).filter((entry) => isDraftEntry(entry) && !isSpentDraft(entry)).reverse();
		const entry = drafts.find((candidate) => {
			const session = sessionOf(ctx, candidate);
			return candidate.sessionId === undefined || (session !== undefined && isOpenDraft(session));
		});
		const session = entry === undefined ? undefined : sessionOf(ctx, entry);
		if (entry === undefined) return undefined;
		if (session !== undefined && !session.alive) void quietly(tend.sessions.revive(session.id, { then: "words" }));
		const launch = entry.launch ?? entry.recipe;
		const choice = acceptedChoiceOf(launch);
		const preview = draftLaunchPreview(launch?.launchPreview, session?.conversation);
		return {
			slot: entry.slot,
			...(session === undefined ? {} : { sessionId: session.id }),
			...(choice === undefined ? {} : { agentChoice: choice }),
			...(preview === undefined ? {} : { launchPreview: preview }),
		};
	};

	const draftSessionOf = async (ctx: WorkerStation, slot: string): Promise<WorkerSession | undefined> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		return entry === undefined || !isDraftEntry(entry) ? undefined : sessionOf(ctx, entry);
	};

	const rest = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const session = await draftSessionOf(ctx, slot);
		if (session === undefined || !session.alive || !isOpenDraft(session)) return;
		await tend.sessions.rest(session.id);
	};

	const revive = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const session = await draftSessionOf(ctx, slot);
		if (session === undefined || session.alive) return;
		await tend.sessions.revive(session.id, { then: "words" });
	};

	const discard = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined || !isDraftEntry(entry)) return;
		const session = sessionOf(ctx, entry);
		if (session !== undefined && !isOpenDraft(session)) return;
		if (entry.sessionId === undefined) await quietly(discardPending(tend, slot));
		else if (session !== undefined) await tend.sessions.delete(session.id);
		await roster.mutate((entries) => ({ entries: entries.filter((candidate) => candidate.slot !== slot), result: undefined }));
	};

	const locking = inSeries();

	const lock = (tend: DraftTend, sessionId: string, words: string): Promise<boolean> => locking(() => lockNow(tend, sessionId, words));

	const lockHeard = async (tend: DraftTend, sessionId: string, words: string, wait: LockWait, signal: AbortSignal): Promise<boolean> => {
		for (const delay of LOCK_RETRY_MS) {
			try {
				return await lock(tend, sessionId, words);
			} catch (error) {
				if (signal.aborted) throw error;
				console.error(`[workers] the draft ${sessionId} could not become a Worker under its first words; trying again in ${delay / 1000}s:`, error);
				await wait(delay, signal);
			}
		}
		return lock(tend, sessionId, words);
	};

	const lockNow = async (tend: DraftTend, sessionId: string, words: string): Promise<boolean> => {
		const entry = await draftOf(sessionId);
		if (entry === undefined) return false;
		const goal = validGoal(words.trim() === "" ? DRAFT_GOAL : words.trim());
		await tend.sessions.rename(sessionId, { displayName: boundedDisplayName(workerIdentity(entry.slot), goalTitle(goal)), subtitle: goal });
		await tend.sessions.show(sessionId);
		await roster.patch(entry.slot, (held) => {
			const { provisional: _, ...locked } = held;
			return { ...locked, goal };
		});
		return true;
	};

	const lockSpoken = async (tend: DraftTend, ctx: WorkerStation): Promise<void> => {
		const spoken = (await roster.entries()).flatMap((entry) => {
			const session = isDraftEntry(entry) ? sessionOf(ctx, entry) : undefined;
			return session !== undefined && isSpoken(session) ? [session.id] : [];
		});
		for (const sessionId of spoken) {
			const page = await quietly(tend.sessions.transcript({ id: sessionId }));
			await lock(tend, sessionId, wordsOf(page?.items ?? [])[0] ?? "");
		}
	};

	const reap = async (tend: DraftTend, ctx: WorkerStation): Promise<void> => {
		const unlisted = ctx.sessions.filter((session) => session.unlisted === true);
		const standing = await roster.entries();
		for (const entry of standing.filter(isSpentDraft)) await quietly(discard(tend, ctx, entry.slot));
		if (unlisted.length === 0) return;
		const owners = standing.filter((entry) => !isSpentDraft(entry));
		const isOwned = (session: WorkerSession): boolean =>
			owners.some((entry) => entry.sessionId === session.id || (isDraftEntry(entry) && entry.sessionId === undefined && entry.slot === slotFromDisplayName(session.displayName)));
		await Promise.all(unlisted.filter((session) => !isOwned(session)).map((session) => quietly(tend.sessions.delete(session.id))));
	};

	return { discard, lock, lockHeard, lockSpoken, reap, reopen, rest, revive };
};

export type WorkerDrafts = ReturnType<typeof createWorkerDrafts>;
