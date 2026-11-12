import { leaseOf, type BlockerUntil, type FeedEntry, type Gate, type GateUntil, type LeaseBook } from "./pr-leases";

export const BLOCKED_LABEL = "tend:blocked";
export type Blocker = Gate & { until: BlockerUntil };
export const isBlocker = (gate: Gate): gate is Blocker => gate.until.kind === "blocker";
export const blockersOf = (gates: readonly Gate[]): Blocker[] => gates.filter(isBlocker);
const waitsOnWords = (blocker: BlockerUntil): string => (blocker.waitsOn === null ? "someone unblocks it" : `${blocker.waitsOn.kind} ${blocker.waitsOn.id} is answered`);
export const blockerWords = (blocker: Blocker): string => `blocker '${blocker.until.reason}' set by ${blocker.until.setByName}`;
export const untilWords = (until: GateUntil): string => {
	if (until.kind === "file") return `${until.pattern} is filed`;
	if (until.kind === "check") return `its ${until.name} check passes`;
	return waitsOnWords(until);
};
export const gateWords = (gate: Gate): string => (isBlocker(gate) ? `${blockerWords(gate)} (until ${untilWords(gate.until)})` : `${gate.name} (until ${untilWords(gate.until)})`);
export const unblockCall = (pr: number, id: string): string => `actions.fixers.unblock({ pr: ${pr}, id: ${JSON.stringify(id)} })`;
export const blockerRefusal = (pr: number, blocker: Blocker): string =>
	`#${pr} is held by ${blockerWords(blocker)}: it stays a draft and does not merge until it clears. Its setter, the Lead or Brian clears it with ${unblockCall(pr, blocker.name)}.`;
export const liftGateCall = (pr: number, name: string): string => `actions.fixers.liftGate({ pr: ${pr}, name: ${JSON.stringify(name)} })`;
export const gateRefusal = (pr: number, gate: Gate): string =>
	isBlocker(gate) ? blockerRefusal(pr, gate) : `#${pr} is gated by ${gateWords(gate)}: it stays a draft with auto-merge off, and it does not merge, until then. Brian can lift the gate with ${liftGateCall(pr, gate.name)}.`;

export const openGateOf = (book: LeaseBook, pr: number): Gate | null => leaseOf(book, pr)?.gates[0] ?? null;
export const openGateFor = (book: LeaseBook, pr: number, isBrian: boolean): Gate | null => leaseOf(book, pr)?.gates.find((gate) => !isBrian || !isBlocker(gate)) ?? null;

export const gatePatternRefusal = (pattern: string): string | null => {
	const segments = pattern.split("/");
	if (pattern === "" || pattern.startsWith("/") || segments.some((segment) => segment === "" || segment === "." || segment === "..")) return `${JSON.stringify(pattern)} is not a plain path under the Workers state directory, like handoffs/the-6234/attack-*.md.`;
	if (segments.slice(0, -1).some((segment) => segment.includes("*"))) return `Only the file name in ${JSON.stringify(pattern)} may hold a *.`;
	return null;
};

export const gateReplaceRefusal = (pr: number, held: Gate | undefined, by: string): string | null =>
	held === undefined || by === "brian" || held.setBy === by ? null : `#${pr}'s ${held.name} gate was set by ${held.setBy}: only they or Brian replace it. Set a gate under another name, or ask Brian.`;

export const withGate = (book: LeaseBook, pr: number, gate: Gate): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, gates: [...lease.gates.filter((held) => held.name !== gate.name), gate] } : lease)),
});
export const withoutGate = (book: LeaseBook, pr: number, name: string): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, gates: lease.gates.filter((gate) => gate.name !== name) } : lease)),
});

export type GatedPr = { number: number; isDraft: boolean; isAutoMergeOn: boolean };
export type GateFix = { pr: number; write: "draft" | "auto-merge off"; gate: Gate };
type DriftRow = { name: string; holds: (pr: GatedPr) => boolean; write: GateFix["write"] };
const DRIFT_ROWS: readonly DriftRow[] = [
	{ name: "out of draft", holds: (pr) => !pr.isDraft, write: "draft" },
	{ name: "auto-merge on", holds: (pr) => pr.isAutoMergeOn, write: "auto-merge off" },
];
export const gateFixesOf = (book: LeaseBook, prs: readonly GatedPr[]): GateFix[] =>
	prs.flatMap((pr) => {
		const gate = leaseOf(book, pr.number)?.gates.find((each) => !isBlocker(each)) ?? null;
		return gate === null ? [] : DRIFT_ROWS.filter((row) => row.holds(pr)).map((row) => ({ pr: pr.number, write: row.write, gate }));
	});

export const gateKey = (pr: number, gate: Gate): string => JSON.stringify([pr, gate.name, gate.at, gate.until]);
export const liftedOf = (book: LeaseBook, met: ReadonlySet<string>, at: string, by: string): { book: LeaseBook; fed: FeedEntry[] } => {
	const fed = book.leases.flatMap((lease) => lease.gates.filter((gate) => met.has(gateKey(lease.pr, gate))).map((gate): FeedEntry => ({ pr: lease.pr, at, by, what: isBlocker(gate) ? `${blockerWords(gate)} cleared: ${untilWords(gate.until)}` : `gate ${gate.name} lifted`, fromHead: lease.head, toHead: lease.head, newWork: false })));
	return { book: { version: 1, leases: book.leases.map((lease) => ({ ...lease, gates: lease.gates.filter((gate) => !met.has(gateKey(lease.pr, gate))) })) }, fed };
};
