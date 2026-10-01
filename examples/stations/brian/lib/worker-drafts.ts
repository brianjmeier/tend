/**
 * New worker drafts: a Worker started the moment the person asks for one,
 * before a word is typed. Its session is spawned unlisted and interactive —
 * no brief, the program waiting — and its roster entry is `provisional`, off
 * the rows. Otherwise it is an ordinary Worker: archive, restore and delete
 * treat it as they treat any. A draft the person steps away from rests — its
 * program stops, the session keeps its words — and stands again when its
 * screen is back. The person's first message lists it; discarding it, or
 * starting it over on another workspace, deletes it where it stands.
 */
import { boundedDisplayName } from "./display-name";
import { validGoal } from "./delegation-admission";
import { quietly } from "./errors";
import { goalTitle } from "./text";
import { slotFromDisplayName, workerIdentity } from "./worker-identity";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { WorkerSession, WorkerStation } from "./worker-tend";

export const DRAFT_GOAL = "New worker";

export interface DraftTend {
	sessions: {
		delete(id: string): Promise<void>;
		rest(id: string): Promise<void>;
		revive(id: string): Promise<unknown>;
		show(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		draft(input: { id: string; draft: string }): Promise<void>;
	};
}

const isDraftEntry = (entry: RosterEntry): boolean => entry.provisional === true;
/** A draft no one can come back to: its launch failed. */
const isSpentDraft = (entry: RosterEntry): boolean => isDraftEntry(entry) && entry.launchFailure !== undefined;

export const createWorkerDrafts = ({
	roster,
	discardPending,
}: {
	roster: WorkerRoster;
	/** The lifecycle's disposal of an entry that never became a session. */
	discardPending(tend: DraftTend, slot: string): Promise<void>;
}) => {
	const draftOf = async (sessionId: string): Promise<RosterEntry | undefined> =>
		(await roster.entries()).find((entry) => isDraftEntry(entry) && entry.sessionId === sessionId);

	const sessionOf = (ctx: WorkerStation, entry: RosterEntry): WorkerSession | undefined =>
		entry.sessionId === undefined ? undefined : ctx.sessions.find((session) => session.id === entry.sessionId);

	/** New worker's way back to the newest draft still standing — its session
	 *  on the board, or its launch under way: answered at once, its words
	 *  where they were, while its program stands again behind the answer. */
	const reopen = async (tend: DraftTend, ctx: WorkerStation): Promise<{ slot: string; sessionId?: string } | undefined> => {
		const drafts = (await roster.entries()).filter((entry) => isDraftEntry(entry) && !isSpentDraft(entry)).reverse();
		const entry = drafts.find((candidate) => candidate.sessionId === undefined || sessionOf(ctx, candidate) !== undefined);
		const session = entry === undefined ? undefined : sessionOf(ctx, entry);
		if (entry === undefined) return undefined;
		if (session !== undefined && !session.alive) void quietly(tend.sessions.revive(session.id));
		return { slot: entry.slot, ...(session === undefined ? {} : { sessionId: session.id }) };
	};

	const draftSessionOf = async (ctx: WorkerStation, slot: string): Promise<WorkerSession | undefined> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		return entry === undefined || !isDraftEntry(entry) ? undefined : sessionOf(ctx, entry);
	};

	/** Stepped away from: the program stops, the session and its words stay. */
	const rest = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const session = await draftSessionOf(ctx, slot);
		if (session === undefined || !session.alive) return;
		await tend.sessions.rest(session.id);
	};

	/** Back on screen: the program stands again behind the words. */
	const revive = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const session = await draftSessionOf(ctx, slot);
		if (session === undefined || session.alive) return;
		await tend.sessions.revive(session.id);
	};

	/** Session and clone go through the lifecycle hook; the entry leaves whole, so
	 *  a draft let go leaves nothing behind. */
	const discard = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined || !isDraftEntry(entry)) return;
		const session = sessionOf(ctx, entry);
		if (entry.sessionId === undefined) await quietly(discardPending(tend, slot));
		else if (session !== undefined) await tend.sessions.delete(session.id);
		await roster.mutate((entries) => ({ entries: entries.filter((candidate) => candidate.slot !== slot), result: undefined }));
	};

	/** The person's first word: the draft becomes the Worker that word asks
	 *  for, listed under it. Answers false when the session is no draft. */
	const lock = async (tend: DraftTend, sessionId: string, words: string): Promise<boolean> => {
		const entry = await draftOf(sessionId);
		if (entry === undefined) return false;
		const goal = validGoal(words.trim() === "" ? DRAFT_GOAL : words.trim());
		await tend.sessions.rename(sessionId, { displayName: boundedDisplayName(workerIdentity(entry.slot), goalTitle(goal)), subtitle: goal });
		/* Shown before the entry stops being a draft, so no reap ever sees a
		   listed-less session without its draft. */
		await tend.sessions.show(sessionId);
		await roster.patch(entry.slot, (held) => {
			const { provisional: _, ...locked } = held;
			return { ...locked, goal };
		});
		return true;
	};

	/** A draft whose launch failed is let go, and so is an unlisted session no
	 *  draft owns — one a restart left behind mid-spawn; every other draft is
	 *  the person's to send, archive or delete. */
	const reap = async (tend: DraftTend, ctx: WorkerStation): Promise<void> => {
		const unlisted = ctx.sessions.filter((session) => session.unlisted === true);
		const standing = await roster.entries();
		for (const entry of standing.filter(isSpentDraft)) await quietly(discard(tend, ctx, entry.slot));
		if (unlisted.length === 0) return;
		const drafts = standing.filter((entry) => isDraftEntry(entry) && !isSpentDraft(entry));
		const isOwned = (session: WorkerSession): boolean =>
			drafts.some((entry) => entry.sessionId === session.id || (entry.sessionId === undefined && entry.slot === slotFromDisplayName(session.displayName)));
		await Promise.all(unlisted.filter((session) => !isOwned(session)).map((session) => quietly(tend.sessions.delete(session.id))));
	};

	/** Words typed before the draft's session stood: its composer's draft. */
	const hold = async (tend: DraftTend, sessionId: string, words: string): Promise<void> => {
		if ((await draftOf(sessionId)) === undefined) throw new Error("That session is no New worker draft.");
		await tend.sessions.draft({ id: sessionId, draft: words });
	};

	return { discard, hold, lock, reap, reopen, rest, revive };
};

export type WorkerDrafts = ReturnType<typeof createWorkerDrafts>;
