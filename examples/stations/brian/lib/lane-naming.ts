import { lineOf, type ConversationNamer } from "./conversation-naming";
import { messageOf } from "./errors";
import { renamedTo, renameSession } from "./session-identity";
import { isRetired } from "./worker-lifecycle";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import type { Seen, WorkerTend } from "./worker-tend";

const NAMING = {
	policy: 3,
	firstRevision: 2,
	retryAfterMs: 60 * 60 * 1000,
} as const;

const needsPolicyMigration = (entry: RosterEntry): boolean =>
	entry.named?.title !== undefined && entry.named.settled !== true && entry.named.policy !== NAMING.policy;

const isDueForNaming = (
	entry: RosterEntry,
	sessions: Seen,
	at: number,
): entry is RosterEntry & { sessionId: string } => {
	if (isRetired(entry) || entry.sessionId === undefined) return false;
	const glance = sessions.get(entry.sessionId)?.conversation;
	if (glance === undefined || glance.status !== "idle") return false;
	if (entry.named === undefined) return glance.revision >= NAMING.firstRevision;
	if (entry.named.settled === true) return false;
	if (needsPolicyMigration(entry)) return true;
	if (entry.named.items === 0) return glance.revision > entry.named.revision;
	return at >= Date.parse(entry.named.at) + NAMING.retryAfterMs;
};

const hasGrown = (entry: RosterEntry, items: number): boolean =>
	entry.named === undefined || entry.named.items === 0 || items > entry.named.items;

const branchOf = (entry: RosterEntry): string | undefined => {
	const workspace = entry.workspace;
	if (workspace?.mode === "isolated" || workspace?.mode === "inherited") return workspace.branch;
	const launched = entry.launch?.workspace;
	return launched !== undefined && "branch" in launched ? launched.branch : undefined;
};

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
		const at = now();
		const candidate = entries.find((entry) => isDueForNaming(entry, sessions, Date.parse(at)));
		if (candidate === undefined) return undefined;
		const sessionId = candidate.sessionId;
		const revision = sessions.get(sessionId)!.conversation!.revision;
		const stamp = {
			items: candidate.named?.items ?? 0,
			title: candidate.named?.title,
			policy: candidate.named?.policy,
			ticket: candidate.named?.ticket,
			settled: false,
		};
		let failure: string | undefined;
		try {
			const transcript = await tend.sessions.transcript({ id: sessionId });
			const spoken = transcript.items.some((item) => lineOf(item) !== undefined);
			if (!spoken) {
				stamp.items = 0;
			} else if (hasGrown(candidate, transcript.items.length) || needsPolicyMigration(candidate)) {
				stamp.items = transcript.items.length;
				const branch = branchOf(candidate);
				const named = await namerFor(tend).name({
					goal: candidate.goal,
					items: transcript.items,
					...(branch === undefined ? {} : { branch }),
				});
				if (named !== undefined) {
					const title = named.trouble !== null && stamp.title !== undefined ? stamp.title : named.title;
					if (title !== stamp.title) await renameSession(tend.sessions, sessionId, renamedTo(title));
					stamp.title = title;
					stamp.policy = NAMING.policy;
					stamp.ticket = named.ticket;
					stamp.settled = named.settled;
					if (named.trouble !== null) failure = `Worker naming is provisional for ${candidate.slot}: ${named.trouble}`;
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
				at,
				...(stamp.title === undefined ? {} : { title: stamp.title }),
				...(stamp.policy === undefined ? {} : { policy: stamp.policy }),
				...(stamp.ticket === undefined ? {} : { ticket: stamp.ticket }),
				...(stamp.settled ? { settled: true } : {}),
			},
		}));
		return failure;
	};

	return { nameOneLane };
};
