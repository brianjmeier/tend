/**
 * New worker drafts: a Worker started the moment the person asks for one,
 * before a word is typed. Its session is spawned unlisted and interactive —
 * no brief, the program waiting — and its roster entry is `provisional`, off
 * the rows. A draft the person steps away from rests: its program stops, and
 * the session keeps its words for when New worker reopens it. The person's
 * first message locks it into an ordinary Worker; only discarding it, or
 * starting it over on another workspace, lets it go — session and clone,
 * archived, then deleted, through the one lifecycle path.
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
		archive(id: string): Promise<void>;
		delete(id: string): Promise<void>;
		rest(id: string): Promise<void>;
		revive(id: string): Promise<unknown>;
		show(id: string): Promise<void>;
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		draft(input: { id: string; draft: string }): Promise<void>;
	};
}

const isDraftEntry = (entry: RosterEntry): boolean => entry.provisional === true;

export const createWorkerDrafts = ({
	roster,
	discardPending,
}: {
	roster: WorkerRoster;
	/** The lifecycle's disposal of an entry that never became a session. */
	discardPending(tend: DraftTend, slot: string): Promise<void>;
}) => {
	/** A session let go: archived through the lifecycle hook, then deleted,
	 *  clone and all — the two ends a session has. */
	const letGo = async (tend: DraftTend, sessionId: string): Promise<void> => {
		await tend.sessions.archive(sessionId);
		await tend.sessions.delete(sessionId);
	};

	const draftOf = async (sessionId: string): Promise<RosterEntry | undefined> =>
		(await roster.entries()).find((entry) => isDraftEntry(entry) && entry.sessionId === sessionId);

	/** The draft New worker reopens: the newest one still standing — its
	 *  session on the board, or its launch still under way. */
	const standing = async (ctx: WorkerStation): Promise<{ slot: string; session?: WorkerSession } | undefined> => {
		const drafts = (await roster.entries()).filter(isDraftEntry).reverse();
		for (const entry of drafts) {
			const session = entry.sessionId === undefined ? undefined : ctx.sessions.find((candidate) => candidate.id === entry.sessionId);
			if (entry.sessionId === undefined || session !== undefined) return { slot: entry.slot, ...(session === undefined ? {} : { session }) };
		}
		return undefined;
	};

	/** Back to a draft: answered at once with its session, its words where
	 *  they were, while its program stands again behind the answer. */
	const reopen = (tend: DraftTend, draft: { slot: string; session?: WorkerSession }): { slot: string; sessionId?: string } => {
		if (draft.session === undefined) return { slot: draft.slot };
		if (!draft.session.alive) void quietly(tend.sessions.revive(draft.session.id));
		return { slot: draft.slot, sessionId: draft.session.id };
	};

	/** Stepped away from: the program stops, the session and its words stay. */
	const rest = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		const session = entry?.sessionId === undefined ? undefined : ctx.sessions.find((candidate) => candidate.id === entry.sessionId);
		if (entry === undefined || !isDraftEntry(entry) || session === undefined || !session.alive) return;
		await tend.sessions.rest(session.id);
	};

	/** Session and clone go through the lifecycle hook; the entry leaves whole, so
	 *  a draft let go leaves nothing behind. */
	const discard = async (tend: DraftTend, ctx: WorkerStation, slot: string): Promise<void> => {
		const entry = (await roster.entries()).find((candidate) => candidate.slot === slot);
		if (entry === undefined || !isDraftEntry(entry)) return;
		const sessionId = entry.sessionId;
		if (sessionId === undefined) await quietly(discardPending(tend, slot));
		else if (ctx.sessions.some((session) => session.id === sessionId)) await letGo(tend, sessionId);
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

	/** An unlisted session no draft owns — one a restart left behind
	 *  mid-spawn — is let go; drafts themselves wait to be sent or let go. */
	const reap = async (tend: DraftTend, ctx: WorkerStation): Promise<void> => {
		const unlisted = ctx.sessions.filter((session) => session.unlisted === true);
		if (unlisted.length === 0) return;
		const drafts = (await roster.entries()).filter(isDraftEntry);
		const isOwned = (session: WorkerSession): boolean =>
			drafts.some((entry) => entry.sessionId === session.id || (entry.sessionId === undefined && entry.slot === slotFromDisplayName(session.displayName)));
		await Promise.all(unlisted.filter((session) => !isOwned(session)).map((session) => quietly(letGo(tend, session.id))));
	};

	/** Words typed before the draft's session stood: its composer's draft. */
	const hold = async (tend: DraftTend, sessionId: string, words: string): Promise<void> => {
		if ((await draftOf(sessionId)) === undefined) throw new Error("That session is no New worker draft.");
		await tend.sessions.draft({ id: sessionId, draft: words });
	};

	return { discard, hold, lock, reap, reopen, rest, standing };
};

export type WorkerDrafts = ReturnType<typeof createWorkerDrafts>;
