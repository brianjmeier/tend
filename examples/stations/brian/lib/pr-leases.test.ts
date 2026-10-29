import { describe, expect, test } from "bun:test";

import { decodeLeaseBook, EMPTY_BOOK, leasePushRefusal, reconcileLeases, withHolder, withReleased, writeOf, type LeaseBook, type LeaseFacts, type LeasePr } from "./pr-leases";

const HEAD = "a".repeat(40);
const MOVED = "b".repeat(40);
const AT = "2026-10-23T01:14:00.000Z";
const LATER = "2026-10-23T01:20:00.000Z";
const PRS = { kind: "station", id: "prs" } as const;
const PUFFIN = { kind: "session", id: "sess-puffin", name: "windy-puffin" } as const;

const pr = (over: Partial<LeasePr> = {}): LeasePr => ({ number: 4058, branch: "brian/the-6234", base: "main", head: HEAD, isDraft: true, project: "document-identity", ...over });
const facts = (over: Partial<LeaseFacts> = {}): LeaseFacts => ({ now: AT, station: "prs", prs: [pr()], alive: [], exited: [], onBranches: [], handed: [], settled: [], pushes: [], book: EMPTY_BOOK, ...over });
const held = (holder: LeaseBook["leases"][number]["holder"], over: Partial<LeaseBook["leases"][number]> = {}): LeaseBook => ({
	version: 1,
	leases: [{ pr: 4058, branch: "brian/the-6234", project: "document-identity", holder, since: AT, head: HEAD, headAt: AT, delegated: [], gates: [], pending: null, released: [], ...over }],
});
const holderOf = (book: LeaseBook, number = 4058) => book.leases.find((lease) => lease.pr === number)?.holder;

describe("who holds a PR's lease", () => {
	test("a Worker on the draft's branch holds it", () => {
		const { book } = reconcileLeases(facts({ alive: [PUFFIN], onBranches: [{ session: PUFFIN, branch: "brian/the-6234" }] }));
		expect(holderOf(book)).toEqual(PUFFIN);
	});

	test("handing it to PRs moves the lease to the PRs station", () => {
		const { book } = reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN], handed: [{ pr: 4058, sessionId: PUFFIN.id }] }));
		expect(holderOf(book)).toEqual(PRS);
	});

	test("a session that handed the PR to PRs does not take the lease back by sitting on its branch, nor take it from the session now holding it", () => {
		const mink = { kind: "session", id: "sess-mink", name: "rustic-mink" } as const;
		const handed = [{ pr: 4058, sessionId: PUFFIN.id }];
		const onBranches = [{ session: PUFFIN, branch: "brian/the-6234" }];
		expect(holderOf(reconcileLeases(facts({ book: held(PRS), alive: [PUFFIN], onBranches, handed })).book)).toEqual(PRS);
		expect(holderOf(reconcileLeases(facts({ book: held(mink), alive: [PUFFIN, mink], onBranches, handed })).book)).toEqual(mink);
	});

	test("an archived holder's draft lease is let go, and the PRs station takes it once the PR is out of draft", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN) })).book)).toBeNull();
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), prs: [pr({ isDraft: false })] })).book)).toEqual(PRS);
	});

	test("a standing holder keeps it, even while another Worker sits on the same branch", () => {
		const other = { kind: "session", id: "sess-mink", name: "rustic-mink" } as const;
		const { book } = reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN, other], onBranches: [{ session: other, branch: "brian/the-6234" }] }));
		expect(holderOf(book)).toEqual(PUFFIN);
	});

	test("a holder whose lane on the PR settled hands it to the station, which keeps it while that session stays on the draft's branch", () => {
		const onBranch = { alive: [PUFFIN], onBranches: [{ session: PUFFIN, branch: "brian/the-6234" }], settled: [{ pr: 4058, sessionId: PUFFIN.id }] };
		const first = reconcileLeases(facts({ ...onBranch, book: held(PUFFIN) }));
		expect(holderOf(first.book)).toEqual(PRS);
		expect(holderOf(reconcileLeases(facts({ ...onBranch, book: first.book })).book)).toEqual(PRS);
	});

	test("a settled session of another PR keeps this PR's lease", () => {
		const { book } = reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN], settled: [{ pr: 3995, sessionId: PUFFIN.id }] }));
		expect(holderOf(book)).toEqual(PUFFIN);
	});

	test("a merged or closed PR's lease ends", () => {
		const { book } = reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN], prs: [] }));
		expect(book.leases).toEqual([]);
	});
});

describe("a session that let its lease go", () => {
	const MINK = { kind: "session", id: "sess-mink", name: "rustic-mink" } as const;
	const onBranch = (...sessions: (typeof PUFFIN | typeof MINK)[]) => ({ alive: sessions, onBranches: sessions.map((session) => ({ session, branch: "brian/the-6234" })) });
	const released = (holder: typeof PRS | null) => withReleased(withHolder(held(PUFFIN), 4058, holder, AT), 4058, PUFFIN.id, AT);

	test("is not handed it back while it sits on the branch, whether the lease is free or with the station", () => {
		const free = reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: released(null) }));
		expect(holderOf(free.book)).toBeNull();
		expect(holderOf(reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: free.book })).book)).toBeNull();
		const station = reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: released(PRS) }));
		expect(holderOf(station.book)).toEqual(PRS);
		expect(holderOf(reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: station.book, prs: [pr({ isDraft: false })] })).book)).toEqual(PRS);
	});

	test("gets it back by pushing to the branch, and the mark is cleared", () => {
		const { book } = reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: released(null), prs: [pr({ head: MOVED })], pushes: [{ at: LATER, sessionId: PUFFIN.id, branches: ["brian/the-6234"] }] }));
		expect(holderOf(book)).toEqual(PUFFIN);
		expect(book.leases[0]!.released).toEqual([]);
	});

	test("gets it back by being granted it, which clears the mark", () => {
		const book = withHolder(released(null), 4058, PUFFIN, LATER);
		expect(holderOf(book)).toEqual(PUFFIN);
		expect(book.leases[0]!.released).toEqual([]);
		expect(holderOf(reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book })).book)).toEqual(PUFFIN);
	});

	test("does not keep another session on the branch, which never let it go, from holding it", () => {
		const { book } = reconcileLeases(facts({ ...onBranch(PUFFIN, MINK), now: LATER, book: released(null) }));
		expect(holderOf(book)).toEqual(MINK);
	});
});

describe("every write is recorded", () => {
	test("a head that moved with no recorded writer is fed as unattributed, and the holder is told once", () => {
		const first = reconcileLeases(facts({ now: LATER, book: held(PUFFIN), alive: [PUFFIN], prs: [pr({ head: MOVED })] }));
		expect(first.fed).toEqual([{ pr: 4058, at: LATER, by: "unattributed", what: "push", fromHead: HEAD, toHead: MOVED, newWork: true }]);
		expect(first.told).toEqual([{ to: PUFFIN.id, requestId: `lease-moved-4058-${MOVED}`, body: expect.stringContaining("no one Tend knows pushed it") }]);
		const again = reconcileLeases(facts({ now: LATER, book: first.book, alive: [PUFFIN], prs: [pr({ head: MOVED })] }));
		expect(again.fed).toEqual([]);
		expect(again.told).toEqual([]);
	});

	test("the holder's own push is fed under its name and tells nobody", () => {
		const { fed, told } = reconcileLeases(facts({ now: LATER, book: held(PUFFIN), alive: [PUFFIN], prs: [pr({ head: MOVED })], pushes: [{ at: AT, sessionId: PUFFIN.id, branches: ["brian/the-6234"] }] }));
		expect(fed).toEqual([{ pr: 4058, at: LATER, by: PUFFIN.id, what: "push", fromHead: HEAD, toHead: MOVED, newWork: true }]);
		expect(told).toEqual([]);
	});

	test("a push to an unheld draft gives the pusher its lease", () => {
		const { book } = reconcileLeases(facts({ now: LATER, book: held(null), alive: [PUFFIN], prs: [pr({ head: MOVED })], pushes: [{ at: AT, sessionId: PUFFIN.id, branches: ["brian/the-6234"] }] }));
		expect(holderOf(book)).toEqual(PUFFIN);
	});
});

describe("the PRs station's own writes", () => {
	const STATION = { kind: "station" } as const;
	test("without the lease it asks the holder rather than writing", () => {
		expect(writeOf(held(PUFFIN), 4058, "rebase", "prs", STATION)).toEqual({ kind: "ask", holder: PUFFIN });
	});

	test("with the lease, or the verb delegated, it writes; an unheld lease is taken first", () => {
		expect(writeOf(held(PRS), 4058, "rebase", "prs", STATION)).toEqual({ kind: "write", tell: null });
		expect(writeOf(held(PUFFIN, { delegated: ["rebase"] }), 4058, "rebase", "prs", STATION)).toEqual({ kind: "write", tell: { holder: PUFFIN, because: "delegated" } });
		expect(writeOf(held(null), 4058, "rebase", "prs", STATION)).toEqual({ kind: "take" });
		expect(writeOf(EMPTY_BOOK, 4058, "rebase", "prs", STATION)).toEqual({ kind: "write", tell: null });
	});

	test("a write the holder asks for runs as its own; one Brian presses runs and tells the holder; another session's is asked for", () => {
		expect(writeOf(held(PUFFIN), 4058, "rebase", "prs", { kind: "session", id: PUFFIN.id })).toEqual({ kind: "write", tell: null });
		expect(writeOf(held(PUFFIN), 4058, "auto-merge", "prs", { kind: "brian" })).toEqual({ kind: "write", tell: { holder: PUFFIN, because: "pressed" } });
		expect(writeOf(held(PUFFIN), 4058, "rebase", "prs", { kind: "session", id: "sess-mink" })).toEqual({ kind: "ask", holder: PUFFIN });
	});
});

describe("Safety refuses a push to someone else's leased branch", () => {
	test("another session's push names the holder and how to ask", () => {
		const refusal = leasePushRefusal(held(PUFFIN), { sessionId: "sess-mink", stationId: "workers" }, ["brian/the-6234"]);
		expect(refusal).toContain("#4058");
		expect(refusal).toContain("windy-puffin");
		expect(refusal).toContain("actions.prs.askLease");
	});

	test("the holder, a session of the holding station, and unleased branches push freely", () => {
		expect(leasePushRefusal(held(PUFFIN), { sessionId: PUFFIN.id, stationId: "workers" }, ["brian/the-6234"])).toBeNull();
		expect(leasePushRefusal(held(PRS), { sessionId: "sess-fixer", stationId: "prs" }, ["brian/the-6234"])).toBeNull();
		expect(leasePushRefusal(held(PUFFIN), { sessionId: "sess-mink", stationId: "workers" }, ["brian/other"])).toBeNull();
		expect(leasePushRefusal(held(null), { sessionId: "sess-mink", stationId: "workers" }, ["brian/the-6234"])).toBeNull();
	});
});

test("a lease book round-trips, and a malformed one is refused", () => {
	const book = held(PUFFIN, { delegated: ["rebase"] });
	expect(decodeLeaseBook(JSON.stringify(book))).toEqual(book);
	expect(decodeLeaseBook(null)).toEqual(EMPTY_BOOK);
	expect(() => decodeLeaseBook(JSON.stringify({ version: 1, leases: [{ pr: "x" }] }))).toThrow();
});

test("a lease book written before releases were recorded reads with none released", () => {
	const { released: _released, ...before } = held(PUFFIN).leases[0]!;
	expect(decodeLeaseBook(JSON.stringify({ version: 1, leases: [before] }))).toEqual(held(PUFFIN));
});
