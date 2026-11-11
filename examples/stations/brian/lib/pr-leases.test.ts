import { describe, expect, test } from "bun:test";

import { decodeLeaseBook, EMPTY_BOOK, IDLE_WAKE_MS, UNPUSHED_KEEP_MS, leasePushRefusal, leaseStatesOf, reconcileLeases, WAKE_GRACE_MS, withHolder, withReleased, writeOf, type IdleHolder, type LeaseBook, type LeaseFacts, type LeasePr } from "./pr-leases";
import { NO_RULES } from "./merge-rules";

const HEAD = "a".repeat(40);
const MOVED = "b".repeat(40);
const AT = "2026-10-23T01:14:00.000Z";
const LATER = "2026-10-23T01:20:00.000Z";
const PRS = { kind: "station", id: "fixers" } as const;
const PUFFIN = { kind: "session", id: "sess-puffin", name: "windy-puffin" } as const;

const pr = (over: Partial<LeasePr> = {}): LeasePr => ({ number: 4058, branch: "brian/the-6234", base: "main", head: HEAD, isDraft: true, project: "document-identity", ...over });
const facts = (over: Partial<LeaseFacts> = {}): LeaseFacts => ({ now: AT, station: "fixers", prs: [pr()], alive: [], exited: [], idle: [], archived: [], onBranches: [], checkouts: [], asked: [], handed: [], settled: [], pushes: [], book: EMPTY_BOOK, ...over });
const held = (holder: LeaseBook["leases"][number]["holder"], over: Partial<LeaseBook["leases"][number]> = {}): LeaseBook => ({
	version: 1,
	leases: [{ pr: 4058, branch: "brian/the-6234", project: "document-identity", holder, since: AT, head: HEAD, headAt: AT, delegated: [], gates: [], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null, declined: [], ...over }],
});
const holderOf = (book: LeaseBook, number = 4058) => book.leases.find((lease) => lease.pr === number)?.holder;

describe("who holds a PR's lease", () => {
	test("a Worker with commits for the draft's branch holds it", () => {
		const { book } = reconcileLeases(facts({ alive: [PUFFIN], onBranches: [{ session: PUFFIN, branch: "brian/the-6234" }], checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: 1, behind: 0 }] }));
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

	test("a holder no longer on the roster lets its draft lease go, and the PRs station takes it once the PR is out of draft", () => {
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

describe("a Worker on a PR's branch takes the lease only with commits to push", () => {
	const DEBATER = { kind: "session", id: "sess-debater", name: "quiet-heron" } as const;
	const FIXER = { kind: "session", id: "sess-fixer", name: "dusky-zorilla" } as const;
	const gap = (session: typeof PUFFIN | typeof DEBATER, ahead: number | null) => ({ sessionId: session.id, branch: "brian/the-6234", ahead, behind: 0 });
	const on = (...sessions: (typeof PUFFIN | typeof DEBATER)[]) => ({ alive: sessions, onBranches: sessions.map((session) => ({ session, branch: "brian/the-6234" })) });

	test("a Worker with nothing to push, or an unknown count, leaves a free lease free and a station's lease with the station", () => {
		for (const ahead of [0, null]) {
			expect(holderOf(reconcileLeases(facts({ ...on(DEBATER), checkouts: [gap(DEBATER, ahead)] })).book)).toBeNull();
			expect(holderOf(reconcileLeases(facts({ ...on(DEBATER), book: held(PRS), checkouts: [gap(DEBATER, ahead)] })).book)).toEqual(PRS);
		}
		expect(holderOf(reconcileLeases(facts({ ...on(DEBATER) })).book)).toBeNull();
	});

	test("a Worker with 2 commits for its branch takes the lease", () => {
		expect(holderOf(reconcileLeases(facts({ ...on(PUFFIN), checkouts: [gap(PUFFIN, 2)] })).book)).toEqual(PUFFIN);
		expect(holderOf(reconcileLeases(facts({ ...on(PUFFIN), book: held(PRS), checkouts: [gap(PUFFIN, 2)] })).book)).toEqual(PUFFIN);
	});

	test("a reader on the branch does not displace a fixer asking for the lease", () => {
		const asked = reconcileLeases(facts({ ...on(DEBATER), alive: [DEBATER, FIXER], book: held(null), asked: [4058], checkouts: [gap(DEBATER, 0)] }));
		expect(holderOf(asked.book)).toBeNull();
		const granted = { ...asked.book, leases: asked.book.leases.map((lease) => ({ ...lease, holder: FIXER })) };
		expect(holderOf(reconcileLeases(facts({ ...on(DEBATER), alive: [DEBATER, FIXER], book: granted, checkouts: [gap(DEBATER, 0)] })).book)).toEqual(FIXER);
	});

	test("a Worker holding the lease keeps it once it has nothing left to push", () => {
		expect(holderOf(reconcileLeases(facts({ ...on(PUFFIN), book: held(PUFFIN), checkouts: [gap(PUFFIN, 0)] })).book)).toEqual(PUFFIN);
	});
});

describe("a session that let its lease go", () => {
	const MINK = { kind: "session", id: "sess-mink", name: "rustic-mink" } as const;
	const onBranch = (...sessions: (typeof PUFFIN | typeof MINK)[]) => ({ alive: sessions, onBranches: sessions.map((session) => ({ session, branch: "brian/the-6234" })) });
	const released = (holder: typeof PRS | null) => withReleased(withHolder(held(PUFFIN), 4058, holder, AT), 4058, PUFFIN.id, AT);
	const pushedThenReleased = () => withReleased(withHolder(held(PUFFIN, { headAt: "2026-10-23T01:00:00.000Z" }), 4058, null, AT), 4058, PUFFIN.id, AT);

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

	test("is not handed it back by a push it made before letting go", () => {
		const pushedFirst = [{ at: "2026-10-23T01:13:00.000Z", sessionId: PUFFIN.id, branches: ["brian/the-6234"] }];
		const { book } = reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: pushedThenReleased(), prs: [pr({ head: MOVED })], pushes: pushedFirst }));
		expect(holderOf(book)).toBeNull();
		expect(book.leases[0]!.released).toEqual([{ sessionId: PUFFIN.id, at: AT }]);
	});

	test("is never told its stopped session lost the lease", () => {
		const pushedFirst = [{ at: "2026-10-23T01:13:00.000Z", sessionId: PUFFIN.id, branches: ["brian/the-6234"] }];
		const free = reconcileLeases(facts({ ...onBranch(PUFFIN), now: LATER, book: pushedThenReleased(), prs: [pr({ head: MOVED })], pushes: pushedFirst }));
		const stopped = reconcileLeases(facts({ exited: [{ session: PUFFIN, supervisor: null }], now: "2026-10-23T02:00:00.000Z", book: free.book, prs: [pr({ head: MOVED })], pushes: pushedFirst }));
		expect([...free.told, ...stopped.told]).toEqual([]);
	});

	test("does not keep another session on the branch, which never let it go, from holding it", () => {
		const { book } = reconcileLeases(facts({ ...onBranch(PUFFIN, MINK), checkouts: [{ sessionId: MINK.id, branch: "brian/the-6234", ahead: 1, behind: 0 }], now: LATER, book: released(null) }));
		expect(holderOf(book)).toEqual(MINK);
	});
});

describe("a holder whose session stopped", () => {
	test("hears once that it lost the lease, however many passes see the drop", () => {
		const passes = ["2026-10-23T01:45:00.000Z", "2026-10-23T01:46:00.000Z", "2026-10-23T02:30:00.000Z"].map((now) =>
			reconcileLeases(facts({ exited: [{ session: PUFFIN, supervisor: null }], now, book: held(PUFFIN), prs: [pr({ isDraft: false })] })));
		const told = passes.flatMap((pass) => pass.told);
		expect(told).toHaveLength(3);
		expect(new Set(told.map((each) => each.requestId)).size).toBe(1);
		expect(told[0]!.body).toContain("the fixers station holds it now");
	});

	test("is not told when it had released the lease itself", () => {
		const { told } = reconcileLeases(facts({ exited: [{ session: PUFFIN, supervisor: null }], now: LATER, book: withReleased(held(PUFFIN), 4058, PUFFIN.id, AT), prs: [pr({ isDraft: false })] }));
		expect(told).toEqual([]);
	});
});

describe("a lease follows its holder's lifecycle", () => {
	const LEAD = { kind: "session", id: "sess-lead", name: "steady-lead" } as const;
	const RESTED = "2026-10-22T09:00:00.000Z";
	const after = (ms: number) => new Date(Date.parse(RESTED) + ms).toISOString();
	const resting = (over: Partial<IdleHolder> = {}): IdleHolder => ({ session: PUFFIN, state: "resting", since: RESTED, said: "Opened #4058 for review.", supervisor: null, ...over });
	const idleFacts = (idle: IdleHolder, over: Partial<LeaseFacts> = {}) => facts({ book: held(PUFFIN), alive: [PUFFIN, LEAD], idle: [idle], ...over });

	test("a resting Worker holding a PR out of draft hands it to PRs, its last words in the feed", () => {
		const { book, fed } = reconcileLeases(idleFacts(resting(), { prs: [pr({ isDraft: false })] }));
		expect(holderOf(book)).toEqual(PRS);
		expect(fed).toEqual([expect.objectContaining({ pr: 4058, by: "fixers", what: expect.stringContaining("lease to the fixers station: windy-puffin came to rest at 09:00") })]);
		expect(fed[0]!.what).toContain("Opened #4058 for review.");
	});

	test("a resting Worker on a draft keeps it until a day idle, is woken once, and then its lease goes free, not to its supervisor", () => {
		const day = reconcileLeases(idleFacts(resting({ supervisor: LEAD }), { now: after(IDLE_WAKE_MS - 60_000) }));
		expect(holderOf(day.book)).toEqual(PUFFIN);
		expect(day.told).toEqual([]);
		const woken = reconcileLeases(idleFacts(resting({ supervisor: LEAD }), { now: after(IDLE_WAKE_MS), book: day.book }));
		expect(holderOf(woken.book)).toEqual(PUFFIN);
		expect(woken.told).toEqual([expect.objectContaining({ to: PUFFIN.id, body: expect.stringContaining("You hold #4058") })]);
		expect(woken.told[0]!.body).toContain("If you stay at rest, the lease goes to a session asking for it, or else to the fixers station.");
		expect(woken.told[0]!.body).not.toContain("steady-lead");
		const again = reconcileLeases(idleFacts(resting({ supervisor: LEAD }), { now: after(IDLE_WAKE_MS + 60_000), book: woken.book }));
		expect(again.told).toEqual([]);
		expect(holderOf(again.book)).toEqual(PUFFIN);
		const moved = reconcileLeases(idleFacts(resting({ supervisor: LEAD }), { now: after(IDLE_WAKE_MS + WAKE_GRACE_MS), book: again.book }));
		expect(holderOf(moved.book)).toEqual(PRS);
		expect(moved.fed).toEqual([expect.objectContaining({ what: expect.stringContaining("lease to the fixers station") })]);
		expect(moved.told).toEqual([expect.objectContaining({ to: LEAD.id, body: "windy-puffin came to rest, so the fixers station holds #4058's lease now. Only its holder pushes to brian/the-6234." })]);
	});

	test("woken, a Worker that rests again later starts a new day; with no supervisor its lease goes to PRs", () => {
		const woken = reconcileLeases(idleFacts(resting(), { now: after(IDLE_WAKE_MS) }));
		const answered = reconcileLeases(idleFacts(resting({ since: after(IDLE_WAKE_MS + 60_000) }), { now: after(IDLE_WAKE_MS + WAKE_GRACE_MS), book: woken.book }));
		expect(holderOf(answered.book)).toEqual(PUFFIN);
		const silent = reconcileLeases(idleFacts(resting(), { now: after(IDLE_WAKE_MS + WAKE_GRACE_MS), book: woken.book }));
		expect(holderOf(silent.book)).toEqual(PRS);
	});

	test("a returned background Worker keeps a draft's lease while it rests, and frees one out of draft, never to its supervisor", () => {
		expect(holderOf(reconcileLeases(idleFacts(resting({ state: "returned", supervisor: LEAD }))).book)).toEqual(PUFFIN);
		expect(holderOf(reconcileLeases(idleFacts(resting({ state: "returned", supervisor: LEAD }), { prs: [pr({ isDraft: false })] })).book)).toEqual(PRS);
	});

	test("an archived Worker's leases go to PRs, supervised or not", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), alive: [LEAD], archived: [{ session: PUFFIN, supervisor: LEAD }] })).book)).toEqual(PRS);
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), archived: [{ session: PUFFIN, supervisor: null }] })).book)).toEqual(PRS);
	});

	test("an archived holder's drop is fed once and tells the PR's lead once that the lease is free", () => {
		const first = reconcileLeases(facts({ book: held(PUFFIN), archived: [{ session: PUFFIN, supervisor: null }] }));
		expect(first.fed).toEqual([expect.objectContaining({ pr: 4058, what: "lease to the fixers station: windy-puffin was archived" })]);
		expect(first.forLead).toEqual([{ requestId: expect.any(String), body: "#4058's lease is free: windy-puffin was archived." }]);
		const again = reconcileLeases(facts({ now: LATER, book: first.book, archived: [{ session: PUFFIN, supervisor: null }] }));
		expect(again.fed).toEqual([]);
		expect(again.forLead).toEqual([]);
	});

	test("a live or resting holder keeps its lease and tells the lead nothing", () => {
		const live = reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN] }));
		expect(holderOf(live.book)).toEqual(PUFFIN);
		expect(live.forLead).toEqual([]);
	});

	test("a holder dropped while a session asks goes to the asker, never the supervisor, and the supervisor hears where it went", () => {
		const archived = reconcileLeases(facts({ book: held(PUFFIN), alive: [LEAD], archived: [{ session: PUFFIN, supervisor: LEAD }], asked: [4058] }));
		expect(holderOf(archived.book)).toBeNull();
		expect(archived.told).toEqual([expect.objectContaining({ to: LEAD.id, body: "windy-puffin was archived, so the session asking for it holds #4058's lease now. Only its holder pushes to brian/the-6234." })]);
		const stopped = reconcileLeases(facts({ book: held(PUFFIN), alive: [LEAD], exited: [{ session: PUFFIN, supervisor: LEAD }], prs: [pr({ isDraft: false })], asked: [4058] }));
		expect(holderOf(stopped.book)).toBeNull();
		expect(stopped.told).toEqual([
			expect.objectContaining({ to: PUFFIN.id, body: expect.stringContaining("your session stopped, so the session asking for it holds it now") }),
			expect.objectContaining({ to: LEAD.id, body: expect.stringContaining("windy-puffin's session stopped, so the session asking for it holds #4058's lease now") }),
		]);
	});

	test("a station-held lease a session asks for goes to the asker rather than a Worker on its branch", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(PRS), alive: [PUFFIN], onBranches: [{ session: PUFFIN, branch: "brian/the-6234" }], checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: 1, behind: 0 }], asked: [4058] })).book)).toBeNull();
	});

	test("a lease its idle or archived holder gives up goes free for a session asking for it", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), archived: [{ session: PUFFIN, supervisor: null }], asked: [4058] })).book)).toBeNull();
		expect(holderOf(reconcileLeases(idleFacts(resting(), { prs: [pr({ isDraft: false })], asked: [4058] })).book)).toBeNull();
	});

	test("a running Worker keeps its leases", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), alive: [PUFFIN], prs: [pr({ isDraft: false })] })).book)).toEqual(PUFFIN);
	});

	test("a resting Worker on the branch of a free draft does not take its lease", () => {
		expect(holderOf(reconcileLeases(facts({ book: held(null), alive: [PUFFIN], idle: [resting()], onBranches: [{ session: PUFFIN, branch: "brian/the-6234" }] })).book)).toBeNull();
	});

	test("each lease names its holder's state and how long it has been idle", () => {
		const book: LeaseBook = { version: 1, leases: [...held(PUFFIN).leases, ...held(LEAD, { pr: 4059 }).leases, ...held(PRS, { pr: 4060 }).leases, ...held(null, { pr: 4061 }).leases, ...held({ kind: "session", id: "sess-old", name: "old-owl" }, { pr: 4062 }).leases] };
		const states = leaseStatesOf(book, { alive: [PUFFIN, LEAD], exited: [], onBranches: [], checkouts: [], idle: [resting()], archived: [{ session: { kind: "session", id: "sess-old", name: "old-owl" }, supervisor: null }] });
		expect(states.get(4058)).toEqual({ state: "resting", idleSince: RESTED, checkout: null });
		expect(states.get(4059)).toEqual({ state: "running", idleSince: null, checkout: null });
		expect(states.get(4060)).toEqual({ state: "station", idleSince: null, checkout: null });
		expect(states.get(4061)).toEqual({ state: "free: the next writer takes it", idleSince: null, checkout: null });
		expect(states.get(4062)).toEqual({ state: "archived", idleSince: null, checkout: null });
	});
});

describe("a holder with unpushed work on the branch", () => {
	const LEAD = { kind: "session", id: "sess-lead", name: "steady-lead" } as const;
	const STOPPED = "2026-10-29T21:30:00.000Z";
	const after = (ms: number) => new Date(Date.parse(STOPPED) + ms).toISOString();
	const stopped = (ahead: number, supervisor: typeof LEAD | null = LEAD, over: Partial<LeaseFacts> = {}) =>
		facts({ now: STOPPED, book: held(PUFFIN), prs: [pr({ isDraft: false })], alive: supervisor === null ? [] : [supervisor], exited: [{ session: PUFFIN, supervisor }], checkouts: ahead === 0 ? [] : [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead, behind: 0 }], ...over });

	test("keeps its lease when its session has stopped with commits it has not pushed", () => {
		const { book, told } = reconcileLeases(stopped(3));
		expect(holderOf(book)).toEqual(PUFFIN);
		expect(told).toEqual([]);
	});

	test("keeps it while resting out of draft, too", () => {
		const resting: IdleHolder = { session: PUFFIN, state: "resting", since: STOPPED, said: null, supervisor: LEAD };
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), prs: [pr({ isDraft: false })], alive: [PUFFIN, LEAD], idle: [resting], checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: 2, behind: 0 }] })).book)).toEqual(PUFFIN);
	});

	test("with nothing unpushed a stopped Worker's lease goes to the station, not its supervisor, and both hear where it went", () => {
		const { book, told } = reconcileLeases(stopped(0));
		expect(holderOf(book)).toEqual(PRS);
		expect(told).toEqual([
			expect.objectContaining({ to: PUFFIN.id, body: expect.stringContaining("your session stopped, so the fixers station holds it now") }),
			expect.objectContaining({ to: LEAD.id, body: expect.stringContaining("windy-puffin's session stopped, so the fixers station holds #4058's lease now") }),
		]);
		expect(told.map((each) => each.body).join("\n")).not.toContain("yours now");
	});

	test("with nothing unpushed and no supervisor the station takes it, as before", () => {
		const { book, told } = reconcileLeases(stopped(0, null));
		expect(holderOf(book)).toEqual(PRS);
		expect(told).toEqual([expect.objectContaining({ to: PUFFIN.id, body: expect.stringContaining("the fixers station holds it now") })]);
	});

	test("unpushed counts only on the PR's own branch", () => {
		expect(holderOf(reconcileLeases(stopped(0, LEAD, { checkouts: [{ sessionId: PUFFIN.id, branch: "brian/other", ahead: 3, behind: 0 }] })).book)).toEqual(PRS);
	});

	test("a stopped Worker whose checkout is only behind the PR head holds nothing unpushed: the station takes it with no keep ask", () => {
		const behind = stopped(0, LEAD, { checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: 0, behind: 1 }] });
		const { book, told } = reconcileLeases(behind);
		expect(holderOf(book)).toEqual(PRS);
		expect(told.map((each) => each.body).join("\n")).not.toContain("not on GitHub");
		expect(reconcileLeases({ ...behind, now: after(UNPUSHED_KEEP_MS + 60_000) }).told.map((each) => each.body).join("\n")).not.toContain("not on GitHub");
	});

	test("a checkout git could not compare with the PR head is never counted as unpushed", () => {
		expect(holderOf(reconcileLeases(stopped(0, LEAD, { checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: null, behind: null }] })).book)).toEqual(PRS);
	});

	test("the keep ask names the commits not on GitHub", () => {
		const first = reconcileLeases(stopped(1));
		const asked = reconcileLeases(stopped(1, LEAD, { now: after(UNPUSHED_KEEP_MS + 60_000), book: first.book }));
		expect(asked.told.map((each) => each.body)).toEqual([expect.stringContaining("with 1 commit on brian/the-6234 not on GitHub")]);
	});

	test("the lease read says how far the holder's checkout is from GitHub, ahead and behind apart", () => {
		const gaps = [{ ahead: 1, behind: 0 }, { ahead: 0, behind: 2 }, { ahead: 1, behind: 1 }, { ahead: null, behind: null }];
		const words = gaps.map((gap) => leaseStatesOf(held(PUFFIN), { alive: [], exited: [{ session: PUFFIN, supervisor: null }], onBranches: [], idle: [], archived: [], checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ...gap }] }).get(4058)!.checkout);
		expect(words).toEqual(["1 commit not on GitHub", "its checkout is 2 behind", "1 commit not on GitHub, and its checkout is 1 behind", "its checkout could not be compared with GitHub"]);
	});

	test("a resting Worker out of draft frees its lease to the station rather than its supervisor", () => {
		const resting: IdleHolder = { session: PUFFIN, state: "resting", since: STOPPED, said: null, supervisor: LEAD };
		expect(holderOf(reconcileLeases(facts({ book: held(PUFFIN), prs: [pr({ isDraft: false })], alive: [PUFFIN, LEAD], idle: [resting] })).book)).toEqual(PRS);
	});

	test("archived with unpushed work, the lease still goes free, not to its supervisor", () => {
		const { book } = reconcileLeases(facts({ book: held(PUFFIN), alive: [LEAD], archived: [{ session: PUFFIN, supervisor: LEAD }], checkouts: [{ sessionId: PUFFIN.id, branch: "brian/the-6234", ahead: 3, behind: 0 }] }));
		expect(holderOf(book)).toEqual(PRS);
	});

	test("stopped longer than the keep limit, its supervisor is asked once, and the lease stays until it answers", () => {
		const first = reconcileLeases(stopped(3));
		const before = reconcileLeases(stopped(3, LEAD, { now: after(UNPUSHED_KEEP_MS - 60_000), book: first.book }));
		expect(before.told).toEqual([]);
		const asked = reconcileLeases(stopped(3, LEAD, { now: after(UNPUSHED_KEEP_MS), book: before.book }));
		expect(holderOf(asked.book)).toEqual(PUFFIN);
		expect(asked.told).toEqual([expect.objectContaining({ to: LEAD.id, body: expect.stringContaining("Keep it, or let it go with actions.fixers.releaseLease({ pr: 4058 })") })]);
		expect(asked.told[0]!.body).toContain("3 commits on brian/the-6234");
		const later = reconcileLeases(stopped(3, LEAD, { now: after(UNPUSHED_KEEP_MS * 3), book: asked.book }));
		expect(holderOf(later.book)).toEqual(PUFFIN);
		expect(later.told).toEqual([]);
		expect(later.forBrian).toEqual([]);
	});

	test("with no supervisor, Brian is asked instead", () => {
		const first = reconcileLeases(stopped(3, null));
		const asked = reconcileLeases(stopped(3, null, { now: after(UNPUSHED_KEEP_MS), book: first.book }));
		expect(holderOf(asked.book)).toEqual(PUFFIN);
		expect(asked.told).toEqual([]);
		expect(asked.forBrian).toEqual([expect.objectContaining({ body: expect.stringContaining("reassignLease") })]);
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
		expect(writeOf(held(PUFFIN), 4058, "rebase", "fixers", STATION)).toEqual({ kind: "ask", holder: PUFFIN });
	});

	test("with the lease, or the verb delegated, it writes; an unheld lease is taken first", () => {
		expect(writeOf(held(PRS), 4058, "rebase", "fixers", STATION)).toEqual({ kind: "write", tell: null });
		expect(writeOf(held(PUFFIN, { delegated: ["rebase"] }), 4058, "rebase", "fixers", STATION)).toEqual({ kind: "write", tell: { holder: PUFFIN, because: "delegated" } });
		expect(writeOf(held(null), 4058, "rebase", "fixers", STATION)).toEqual({ kind: "take" });
		expect(writeOf(EMPTY_BOOK, 4058, "rebase", "fixers", STATION)).toEqual({ kind: "write", tell: null });
	});

	test("a write the holder asks for runs as its own; one Brian presses runs and tells the holder; another session's is asked for", () => {
		expect(writeOf(held(PUFFIN), 4058, "rebase", "fixers", { kind: "session", id: PUFFIN.id })).toEqual({ kind: "write", tell: null });
		expect(writeOf(held(PUFFIN), 4058, "auto-merge", "fixers", { kind: "brian" })).toEqual({ kind: "write", tell: { holder: PUFFIN, because: "pressed" } });
		expect(writeOf(held(PUFFIN), 4058, "rebase", "fixers", { kind: "session", id: "sess-mink" })).toEqual({ kind: "ask", holder: PUFFIN });
	});
});

describe("Safety refuses a push to someone else's leased branch", () => {
	test("another session's push names the holder and how to ask", () => {
		const refusal = leasePushRefusal(held(PUFFIN), { sessionId: "sess-mink", stationId: "workers" }, ["brian/the-6234"], "fixers");
		expect(refusal).toContain("#4058");
		expect(refusal).toContain("windy-puffin");
		expect(refusal).toContain("actions.fixers.askLease");
	});

	test("the holder, a session of the holding station, and unleased branches push freely", () => {
		expect(leasePushRefusal(held(PUFFIN), { sessionId: PUFFIN.id, stationId: "workers" }, ["brian/the-6234"], "fixers")).toBeNull();
		expect(leasePushRefusal(held(PRS), { sessionId: "sess-fixer", stationId: "fixers" }, ["brian/the-6234"], "fixers")).toBeNull();
		expect(leasePushRefusal(held(PUFFIN), { sessionId: "sess-mink", stationId: "workers" }, ["brian/other"], "fixers")).toBeNull();
		expect(leasePushRefusal(held(null), { sessionId: "sess-mink", stationId: "workers" }, ["brian/the-6234"], "fixers")).toBeNull();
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

test("a lease book written before wakes were kept reads as never woken", () => {
	const { woke: _, ...older } = held(PUFFIN).leases[0]!;
	expect(decodeLeaseBook(JSON.stringify({ version: 1, leases: [older] }))).toEqual(held(PUFFIN));
});

test("a lease book written before unpushed work was kept reads as keeping nothing", () => {
	const { kept: _, ...older } = held(PUFFIN).leases[0]!;
	expect(decodeLeaseBook(JSON.stringify({ version: 1, leases: [older] }))).toEqual(held(PUFFIN));
	const kept = held(PUFFIN, { kept: { since: AT, asked: null } });
	expect(decodeLeaseBook(JSON.stringify(kept))).toEqual(kept);
});

test("a lease book written before Brian's holds were kept reads as unheld, and a hold round-trips", () => {
	const { hold: _, ...older } = held(PUFFIN).leases[0]!;
	expect(decodeLeaseBook(JSON.stringify({ version: 1, leases: [older] }))).toEqual(held(PUFFIN));
	const kept = held(PUFFIN, { hold: { by: "brian", at: AT } });
	expect(decodeLeaseBook(JSON.stringify(kept))).toEqual(kept);
	expect(() => decodeLeaseBook(JSON.stringify(held(PUFFIN, { hold: { by: "sess-mink", at: AT } as never })))).toThrow("malformed");
});
