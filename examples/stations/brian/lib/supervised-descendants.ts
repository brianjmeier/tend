import { groupBy } from "./group-by";
import { isRetired, type RosterEntry } from "./roster-entry";
import type { LifecycleSession } from "./worker-lifecycle";

const MAX_DEPTH = 32;

export type Descendant =
	| { readonly kind: "landed"; readonly slot: string; readonly sessionId: string }
	| { readonly kind: "pending"; readonly slot: string };

export type DescendantEnd = "archive" | "delete";

type Supervised = RosterEntry & { supervisor: string };

const descendantOf = (entry: Supervised): Descendant =>
	entry.sessionId === undefined ? { kind: "pending", slot: entry.slot } : { kind: "landed", slot: entry.slot, sessionId: entry.sessionId };

export const supervisedDescendants = (
	entries: readonly RosterEntry[],
	rootSessionId: string,
	sessions: readonly LifecycleSession[],
): Descendant[] => {
	const visible = new Set(sessions.map((session) => session.id));
	const isSupervisedHere = (entry: RosterEntry): entry is Supervised =>
		entry.role === "background" &&
		entry.supervisor !== null &&
		!isRetired(entry) &&
		(entry.sessionId === undefined || visible.has(entry.sessionId));
	const supervised = groupBy(entries.filter(isSupervisedHere), (entry) => entry.supervisor);
	const found: Array<{ entry: Descendant; depth: number }> = [];
	const seen = new Set<string>([rootSessionId]);
	let frontier = [{ sessionId: rootSessionId, depth: 0 }];
	while (frontier.length > 0 && frontier[0]!.depth < MAX_DEPTH) {
		const next: Array<{ sessionId: string; depth: number }> = [];
		for (const { sessionId, depth } of frontier) {
			const children = (supervised.get(sessionId) ?? []).map(descendantOf).filter((child) => child.kind === "pending" || !seen.has(child.sessionId));
			for (const child of children) {
				found.push({ entry: child, depth: depth + 1 });
				if (child.kind === "landed") {
					seen.add(child.sessionId);
					next.push({ sessionId: child.sessionId, depth: depth + 1 });
				}
			}
		}
		frontier = next;
	}
	return found
		.sort((left, right) => right.depth - left.depth)
		.map(({ entry }) => entry);
};

export const isLanded = (child: Descendant): child is Extract<Descendant, { kind: "landed" }> => child.kind === "landed";

export const endLanded = (
	tend: { sessions: { archive(id: string): Promise<void>; delete(id: string): Promise<void> } },
	child: Extract<Descendant, { kind: "landed" }>,
	how: DescendantEnd,
): Promise<void> => (how === "delete" ? tend.sessions.delete(child.sessionId) : tend.sessions.archive(child.sessionId));
