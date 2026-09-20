/**
 * A settled lane named from its own words: one naming pass per reconcile,
 * bounded by `NAMING` so a chatty stream never asks the model twice for the
 * same conversation, and a title once given is a stable navigation label.
 */
import { lineOf, type ConversationNamer } from "./conversation-naming";
import { messageOf } from "./errors";
import { isRetired } from "./worker-lifecycle";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerTend } from "./worker-tend";

/** When a lane is asked what it is about. Revisions tick per stream event
 *  (a turn is many), items per message; the first name waits for a prompt
 *  and an answer, later ones for a real stretch of new conversation. */
const NAMING = {
	policy: 2,
	firstRevision: 2,
	revisionsBetween: 40,
	itemsBetween: 6,
} as const;

/** A settled lane the namer should look at: never named and past its first
 *  revision; named under an older policy; or moved enough since the last look.
 *  Last looked at over silence, the very next movement may be the first words,
 *  so it is read again as soon as anything happens. */
const isDueForNaming = (
	entry: RosterEntry,
	sessions: Seen,
): entry is RosterEntry & { sessionId: string } => {
	if (isRetired(entry) || entry.sessionId === undefined) return false;
	const glance = sessions.get(entry.sessionId)?.conversation;
	if (glance === undefined || glance.status !== "idle") return false;
	if (entry.named === undefined) return glance.revision >= NAMING.firstRevision;
	if (entry.named.title !== undefined) return needsPolicyMigration(entry);
	if (entry.named.items === 0) return glance.revision > entry.named.revision;
	return glance.revision >= entry.named.revision + NAMING.revisionsBetween;
};

/** A title given under an earlier naming policy is asked for again. */
const needsPolicyMigration = (entry: RosterEntry): boolean =>
	entry.named?.title !== undefined && entry.named.policy !== NAMING.policy;

/** The conversation has enough new items since the last look to be worth asking again. */
const hasGrown = (entry: RosterEntry, items: number): boolean =>
	entry.named === undefined || entry.named.items === 0 || items >= entry.named.items + NAMING.itemsBetween;

export const createLaneNaming = ({
	roster,
	now,
	namerFor,
}: {
	roster: WorkerRoster;
	now: () => string;
	namerFor?: (tend: WorkerTend) => ConversationNamer;
}) => {
	/**
	 * One naming pass per reconcile: the first settled lane whose conversation
	 * has not yet received a successful automatic name gets its transcript
	 * excerpted and named.
	 * The revision gate is what the glance already carries, so a pass costs
	 * nothing until a lane has actually moved; the item gate, checked after
	 * the read, keeps a chatty stream (many revisions, few messages) from
	 * asking the model again for the same conversation. A successful title is
	 * a stable navigation label and is never replaced by later implementation
	 * chatter. A no-answer or failed attempt is stamped and retried only after
	 * the lane has moved on.
	 */
	const nameOneLane = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<string | undefined> => {
		if (namerFor === undefined) return undefined;
		const candidate = entries.find((entry) => isDueForNaming(entry, sessions));
		if (candidate === undefined) return undefined;
		const sessionId = candidate.sessionId;
		const revision = sessions.get(sessionId)!.conversation!.revision;
		const stamp = {
			items: candidate.named?.items ?? 0,
			title: candidate.named?.title,
			policy: candidate.named?.policy,
		};
		let failure: string | undefined;
		try {
			const transcript = await tend.sessions.transcript({ id: sessionId });
			/* A silent conversation has nothing to be named after: asked about
			   nothing, the model names the asking ("Conversation Title
			   Generation", 2026-08-26). Silence is stamped as items 0, never
			   as a title. */
			const spoken = transcript.items.some((item) => lineOf(item) !== undefined);
			if (!spoken) {
				stamp.items = 0;
			} else if (hasGrown(candidate, transcript.items.length) || needsPolicyMigration(candidate)) {
				stamp.items = transcript.items.length;
				const named = await namerFor(tend).name({ goal: candidate.goal, items: transcript.items });
				if (named !== undefined) {
					if (named !== stamp.title) await tend.sessions.rename(sessionId, { displayName: named });
					stamp.title = named;
					stamp.policy = NAMING.policy;
				}
			}
		} catch (error) {
			failure = `Worker naming failed for ${candidate.slot}: ${messageOf(error)}`;
		}
		await roster.patch(candidate.slot, (entry) => ({
			...entry,
			named: {
				revision,
				items: stamp.items,
				at: now(),
				...(stamp.title === undefined ? {} : { title: stamp.title }),
				...(stamp.policy === undefined ? {} : { policy: stamp.policy }),
			},
		}));
		return failure;
	};

	return { nameOneLane };
};
