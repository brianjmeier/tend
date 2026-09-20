import { isRetired, type RosterEntry } from "./roster-entry";
import type { LifecycleSession } from "./worker-lifecycle";

const MAX_DEPTH = 32;

/** A background Worker under a supervisor, with the session it stands in. */
type Supervised = RosterEntry & { supervisor: string; sessionId: string };

/**
 * The supervised background subtree, deepest-first.
 *
 * Supervision is a live link: only a background Worker this context can still
 * see is walked, so a Worker that moved away detaches itself and its subtree
 * from the cascade exactly as the lifecycle table requires. A frontline Worker
 * is a peer, never a descendant, so the walk never crosses one.
 */
export const supervisedDescendants = (
	entries: readonly RosterEntry[],
	rootSessionId: string,
	sessions: readonly LifecycleSession[],
): RosterEntry[] => {
	const visible = new Set(sessions.map((session) => session.id));
	const isSupervisedHere = (entry: RosterEntry): entry is Supervised =>
		entry.role === "background" &&
		entry.supervisor !== null &&
		entry.sessionId !== undefined &&
		!isRetired(entry) &&
		visible.has(entry.sessionId);
	const supervised = new Map<string, Supervised[]>();
	for (const entry of entries.filter(isSupervisedHere)) {
		const siblings = supervised.get(entry.supervisor);
		if (siblings === undefined) supervised.set(entry.supervisor, [entry]);
		else siblings.push(entry);
	}
	const found: Array<{ entry: RosterEntry; depth: number }> = [];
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
