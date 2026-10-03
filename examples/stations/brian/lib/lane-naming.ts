import { lineOf, type ConversationNamer } from "./conversation-naming";
import { messageOf } from "./errors";
import { isRetired } from "./worker-lifecycle";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerTend } from "./worker-tend";

const NAMING = {
	policy: 2,
	firstRevision: 2,
	revisionsBetween: 40,
	itemsBetween: 6,
} as const;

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

const needsPolicyMigration = (entry: RosterEntry): boolean =>
	entry.named?.title !== undefined && entry.named.policy !== NAMING.policy;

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
