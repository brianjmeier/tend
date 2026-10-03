import { groupBy } from "./group-by";
import { isRetired, type RosterEntry } from "./roster-entry";
import type { LifecycleSession } from "./worker-lifecycle";

const MAX_DEPTH = 32;

export type Supervised = RosterEntry & { supervisor: string; sessionId: string };

export const supervisedDescendants = (
	entries: readonly RosterEntry[],
	rootSessionId: string,
	sessions: readonly LifecycleSession[],
): Supervised[] => {
	const visible = new Set(sessions.map((session) => session.id));
	const isSupervisedHere = (entry: RosterEntry): entry is Supervised =>
		entry.role === "background" &&
		entry.supervisor !== null &&
		entry.sessionId !== undefined &&
		!isRetired(entry) &&
		visible.has(entry.sessionId);
	const supervised = groupBy(entries.filter(isSupervisedHere), (entry) => entry.supervisor);
	const found: Array<{ entry: Supervised; depth: number }> = [];
	const seen = new Set<string>([rootSessionId]);
	let frontier = [{ sessionId: rootSessionId, depth: 0 }];
	while (frontier.length > 0 && frontier[0]!.depth < MAX_DEPTH) {
		const next: Array<{ sessionId: string; depth: number }> = [];
		for (const { sessionId, depth } of frontier) {
			const children = (supervised.get(sessionId) ?? []).filter((child) => !seen.has(child.sessionId));
			for (const child of children) {
				seen.add(child.sessionId);
				found.push({ entry: child, depth: depth + 1 });
				next.push({ sessionId: child.sessionId, depth: depth + 1 });
			}
		}
		frontier = next;
	}
	return found
		.sort((left, right) => right.depth - left.depth)
		.map(({ entry }) => entry);
};
