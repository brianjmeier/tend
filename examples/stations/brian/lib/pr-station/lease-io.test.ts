import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { writePrsFile } from "./io";
import { checkoutGapVia, leaseIoOf, realLeaseFiles, type LeaseGit, type WorkerLife } from "./lease-io";
import { feedPath, pushLogPath } from "../lease-paths";
import type { FeedEntry } from "../pr-leases";
import { EXITED_GRACE_MS } from "../session-life";
import type { RosterEntry } from "../roster-entry";

const HERON = "sess-heron";
const PLANNER: RosterEntry = { slot: "humble-heron", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "humble-heron", goal: "plan the RLS stack", sessionId: HERON };

const judged = (life: WorkerLife) => {
	let nowMs = 0;
	const leases = leaseIoOf({
		station: "fixers",
		environment: { HOME: "/home/dev" },
		files: { read: async () => null, write: async () => {}, append: async () => {}, list: async () => [] },
		workers: async () => [PLANNER],
		life: async () => life,
		now: () => nowMs,
		own: () => [],
		send: async () => {},
		wakeKeeper: async (project) => `sess-keeper-${project}`,
		git: async () => ({ exitCode: 0, stdout: "0\n" }),
		warn: () => {},
		answered: () => false,
	});
	return { leases, wait: (ms: number) => { nowMs += ms; } };
};

describe("how long a resting holder stands", () => {
	test("a conversation Tend parked between turns is idle past the grace, not exited", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "exited", turnEnd: { kind: "ended" } } });
		await leases.sessions([]);
		wait(EXITED_GRACE_MS + 60_000);
		const lives = await leases.sessions([]);
		expect(lives.exited).toEqual([]);
		expect(lives.idle.map((idle) => idle.session.id)).toEqual([HERON]);
	});

	test("a conversation whose program exited is exited once the grace has passed", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "exited", turnEnd: { kind: "exited", code: 0 } } });
		await leases.sessions([]);
		wait(EXITED_GRACE_MS + 60_000);
		expect((await leases.sessions([])).exited.map((holder) => holder.session.id)).toEqual([HERON]);
	});

	test("a failed conversation is exited once the grace has passed", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "failed" } });
		await leases.sessions([]);
		wait(EXITED_GRACE_MS + 60_000);
		expect((await leases.sessions([])).exited.map((holder) => holder.session.id)).toEqual([HERON]);
	});
});

describe("whose state decides a holder's lease", () => {
	const bookHeldBy = (holder: { id: string; name: string }) => JSON.stringify({ version: 1, leases: [{ pr: 3605, branch: "brian/pack-2", project: "packs", holder: { kind: "session", ...holder }, since: "2026-10-30T13:00:00.000Z", head: "b".repeat(40), headAt: "2026-10-30T13:00:00.000Z", delegated: [], gates: [], pending: null }] });
	const leasesOver = (book: string, workers: readonly RosterEntry[], life: (sessionId: string) => WorkerLife) => {
		const files = new Map<string, string>();
		const leases = leaseIoOf({
			station: "fixers",
			environment: { HOME: "/home/dev" },
			files: { read: async (path) => files.get(path) ?? (path.endsWith("book.json") ? book : null), write: async (path, text) => { files.set(path, text); }, append: async () => {}, list: async () => [] },
			workers: async () => workers,
			life: async (sessionId) => life(sessionId),
			now: () => 0,
			own: () => [],
			send: async () => {},
			wakeKeeper: async (project) => `sess-keeper-${project}`,
			git: async () => ({ exitCode: 0, stdout: "0\n" }),
			warn: () => {},
			answered: () => false,
		});
		return leases;
	};

	test("a holder absent from every roster that Tend answers gone is archived", async () => {
		const leases = leasesOver(bookHeldBy({ id: "sess-2a786581-a62f", name: "bf6f1418" }), [], () => null);
		const lives = await leases.sessions([]);
		expect(lives.archived).toEqual([{ session: { kind: "session", id: "sess-2a786581-a62f", name: "bf6f1418" }, supervisor: null }]);
		expect(lives.alive).toEqual([]);
	});

	test("a rostered holder Tend answers gone is archived under its supervisor", async () => {
		const supervised: RosterEntry = { ...PLANNER, role: "background", supervisor: "sess-egret" };
		const egret: RosterEntry = { slot: "gilded-egret", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "gilded-egret", goal: "consolidate pack 2", sessionId: "sess-egret" };
		const leases = leasesOver(bookHeldBy({ id: HERON, name: "humble-heron" }), [supervised, egret], (sessionId) => (sessionId === HERON ? null : { alive: true, conversation: { status: "running" } }));
		expect((await leases.sessions([])).archived).toEqual([{ session: { kind: "session", id: HERON, name: "humble-heron" }, supervisor: { kind: "session", id: "sess-egret", name: "gilded-egret" } }]);
	});

	test("a holder recorded by its Worker id resolves to its session", async () => {
		const leases = leasesOver(bookHeldBy({ id: "humble-heron", name: "humble-heron" }), [PLANNER], () => ({ alive: true, conversation: { status: "running" } }));
		const lives = await leases.sessions([]);
		expect((await leases.book()).leases[0]!.holder).toEqual({ kind: "session", id: HERON, name: "humble-heron" });
		expect(lives.alive.map((holder) => holder.id)).toEqual([HERON]);
		expect(lives.archived).toEqual([]);
	});

	test("a running holder outside every roster keeps standing", async () => {
		const leases = leasesOver(bookHeldBy({ id: HERON, name: "humble-heron" }), [], () => ({ alive: true, conversation: { status: "running" } }));
		const lives = await leases.sessions([]);
		expect(lives.archived).toEqual([]);
		expect(lives.alive.map((holder) => holder.id)).toEqual([HERON]);
	});
});

describe("how far a holder's checkout is from the PR's head on GitHub", () => {
	const roots: string[] = [];
	afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });
	const run = (cwd: string, ...argv: string[]): string => {
		const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...argv], { cwd, encoding: "utf8" });
		if (result.status !== 0) throw new Error(`git ${argv.join(" ")}: ${result.stderr}`);
		return result.stdout.trim();
	};
	const commit = (cwd: string, message: string): string => {
		run(cwd, "commit", "--allow-empty", "-q", "-m", message);
		return run(cwd, "rev-parse", "HEAD");
	};
	const calls: (readonly string[])[] = [];
	const git: LeaseGit = async (argv, cwd) => {
		calls.push(argv);
		const result = spawnSync("git", [...argv], { cwd, encoding: "utf8" });
		return { exitCode: result.status ?? 1, stdout: result.stdout };
	};
	const BRANCH = "brian/the-6234";
	const repos = () => {
		const root = mkdtempSync(join(tmpdir(), "lease-gap-"));
		roots.push(root);
		const origin = join(root, "origin.git");
		const holder = join(root, "holder");
		const other = join(root, "other");
		run(root, "init", "-q", "--bare", "-b", BRANCH, origin);
		run(root, "clone", "-q", origin, holder);
		run(holder, "checkout", "-q", "-b", BRANCH);
		const base = commit(holder, "base");
		run(holder, "push", "-q", "origin", BRANCH);
		run(root, "clone", "-q", "-b", BRANCH, origin, other);
		return { holder, other, base };
	};
	const pushedFrom = (cwd: string, message: string): string => {
		const sha = commit(cwd, message);
		run(cwd, "push", "-q", "origin", BRANCH);
		return sha;
	};
	const gapOf = (holder: string, head: string) => checkoutGapVia(git, () => null)("sess-puffin", holder, BRANCH, head);

	test("a checkout one commit behind the PR head, with stale tracking refs, has nothing unpushed", async () => {
		const { holder, other, base } = repos();
		pushedFrom(holder, "local");
		run(holder, "update-ref", `refs/remotes/origin/${BRANCH}`, base);
		run(other, "pull", "-q", "--ff-only");
		const head = pushedFrom(other, "station rebased on top");
		expect(await gapOf(holder, head)).toEqual({ ahead: 0, behind: 1 });
	});

	test("a checkout with one local commit not on the PR head is one ahead", async () => {
		const { holder, base } = repos();
		commit(holder, "not pushed");
		expect(await gapOf(holder, base)).toEqual({ ahead: 1, behind: 0 });
	});

	test("a diverged checkout is ahead and behind at once", async () => {
		const { holder, other } = repos();
		commit(holder, "not pushed");
		const head = pushedFrom(other, "pushed elsewhere");
		expect(await gapOf(holder, head)).toEqual({ ahead: 1, behind: 1 });
	});

	test("a head missing from the checkout is fetched read-only, and when the fetch fails nothing counts as unpushed", async () => {
		const { holder } = repos();
		commit(holder, "not pushed");
		calls.length = 0;
		expect(await gapOf(holder, "f".repeat(40))).toEqual({ ahead: null, behind: null });
		expect(calls).toContainEqual(["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", "f".repeat(40)]);
		expect(calls.some((argv) => argv[0] === "rev-list")).toBe(false);
	});
});

describe("a lease file that is not JSON", () => {
	const reading = (text: string) => leaseIoOf({
		station: "fixers",
		environment: { HOME: "/home/dev" },
		files: { read: async () => text, write: async () => {}, append: async () => {}, list: async () => [] },
		workers: async () => [],
		life: async () => ({ alive: true }),
		now: () => 0,
		own: () => [],
		send: async () => {},
		wakeKeeper: async (project) => `sess-keeper-${project}`,
		git: async () => ({ exitCode: 0, stdout: "0\n" }),
		warn: () => {},
		answered: () => false,
	});

	test("a NUL-filled lease book is refused naming the file, never a raw parse error", async () => {
		const leases = reading("\0".repeat(64));
		await expect(leases.book()).rejects.toThrow(/^\/home\/dev\/\.local\/state\/tend\/.*leases.*\.json is not JSON \(JSON Parse error: Unrecognized token/);
		await expect(leases.keepers()).rejects.toThrow(/ is not JSON \(/);
	});
});

describe("a lease feed or push log damaged by a cut-off write", () => {
	const roots: string[] = [];
	afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });
	const entry = (pr: number, what: string): FeedEntry => ({ pr, at: "2026-11-02T03:00:00.000Z", by: "fixers", what, fromHead: "a".repeat(40), toHead: "b".repeat(40), newWork: false });
	const onDisk = () => {
		const root = mkdtempSync(join(tmpdir(), "lease-feed-"));
		roots.push(root);
		const environment = { XDG_STATE_HOME: root };
		const warnings: string[] = [];
		const leases = leaseIoOf({
			station: "fixers",
			environment,
			files: realLeaseFiles(writePrsFile),
			workers: async () => [],
			life: async () => null,
			now: () => Date.parse("2026-11-02T06:00:00.000Z"),
			own: () => [],
			send: async () => {},
			wakeKeeper: async (project) => `sess-keeper-${project}`,
			git: async () => ({ exitCode: 0, stdout: "0\n" }),
			warn: (line) => { warnings.push(line); },
			answered: () => false,
		});
		const feed = feedPath(environment, "packs");
		mkdirSync(dirname(feed), { recursive: true });
		return { leases, warnings, feed, pushes: pushLogPath(environment) };
	};
	const line = (value: FeedEntry) => `${JSON.stringify(value)}\n`;
	const damaged = `${line(entry(1, "push"))}${"\u0000".repeat(64)}\n${line(entry(2, "lease to windy-puffin"))}{"pr":3,"at":"2026-11-02T03:0`;

	test("every valid entry reads back around a line of NUL bytes and a half line, and the skip is logged once", async () => {
		const { leases, warnings, feed } = onDisk();
		writeFileSync(feed, damaged);
		expect(await leases.feedOf("packs")).toEqual([entry(1, "push"), entry(2, "lease to windy-puffin")]);
		await leases.feedOf("packs");
		expect(warnings).toEqual([`${feed}: skipped 2 damaged feed lines (likely a cut-off write)`]);
	});

	test("the next append rewrites the feed to its valid lines and keeps the damaged original beside it", async () => {
		const { leases, feed } = onDisk();
		writeFileSync(feed, damaged);
		await leases.feed("packs", [entry(4, "push")]);
		expect(readFileSync(feed, "utf8")).toBe([entry(1, "push"), entry(2, "lease to windy-puffin"), entry(4, "push")].map(line).join(""));
		expect(statSync(feed).mode & 0o777).toBe(0o600);
		const kept = readdirSync(dirname(feed)).filter((name) => name.startsWith("packs.jsonl.damaged-"));
		expect(kept).toHaveLength(1);
		expect(readFileSync(join(dirname(feed), kept[0]!), "utf8")).toBe(damaged);
	});

	test("a clean feed is appended to as it is, and nothing is kept aside or logged", async () => {
		const { leases, warnings, feed } = onDisk();
		writeFileSync(feed, line(entry(1, "push")));
		await leases.feed("packs", [entry(2, "push")]);
		expect(readFileSync(feed, "utf8")).toBe(line(entry(1, "push")) + line(entry(2, "push")));
		expect(readdirSync(dirname(feed))).toEqual(["packs.jsonl"]);
		expect(warnings).toEqual([]);
	});

	test("a push log cut off mid-write reads as no pushes, and the skip is logged once", async () => {
		const { leases, warnings, pushes } = onDisk();
		writeFileSync(pushes, `[{"at":"2026-11-02T03:00:00.000Z","sessionId":"sess-puffin","branches":["brian/x"]},${"\u0000".repeat(32)}`);
		expect(await leases.pushes()).toEqual([]);
		await leases.pushes();
		expect(warnings).toEqual([`${pushes}: skipped 1 damaged push log line (likely a cut-off write)`]);
	});

	test("a clean push log reads every push", async () => {
		const { leases, warnings, pushes } = onDisk();
		const record = { at: "2026-11-02T03:00:00.000Z", sessionId: "sess-puffin", branches: ["brian/x"] };
		writeFileSync(pushes, JSON.stringify([record]));
		expect(await leases.pushes()).toEqual([record]);
		expect(warnings).toEqual([]);
	});
});

describe("the sessions a lease may be given to", () => {
	const SESSION_ID = /^(sess-)?[0-9a-f]{8}-[0-9a-f]{4}/;
	const worker = (sessionId: string, slot: string, over: Partial<RosterEntry> = {}): RosterEntry => ({ slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: "work", sessionId, ...over });
	const candidatesOver = async (workers: readonly RosterEntry[], own: readonly { id: string; callsign: string; displayName?: string; refs?: { kind: string; id: string }[]; parentId?: string }[]) => {
		const leases = leaseIoOf({
			station: "fixers",
			environment: { HOME: "/home/dev" },
			files: { read: async () => null, write: async () => {}, append: async () => {}, list: async () => [] },
			workers: async () => workers,
			life: async () => ({ alive: true, conversation: { status: "running" } }),
			now: () => 0,
			own: () => own,
			send: async () => {},
			wakeKeeper: async (project) => `sess-keeper-${project}`,
			git: async () => ({ exitCode: 0, stdout: "0\n" }),
			warn: () => {},
			answered: () => false,
		});
		return (await leases.sessions([])).candidates;
	};

	test("a Worker is named by its callsign and carries its refs and supervisor; one without a callsign or title is left out", async () => {
		const stork = worker("a94a4973-2b11-4c1f-9d2e-0123456789ab", "e6377c84-7a51-43aa-8f00-0123456789ab", { supervisor: "sess-egret", recipe: { workspace: { mode: "conversation" }, refs: [{ kind: "ticket", id: "THE-6124" }] } });
		const nameless = worker("b1c2d3e4-0000-4000-8000-0123456789ab", "f0e1d2c3-0000-4000-8000-0123456789ab");
		const titled = worker("c1c2d3e4-0000-4000-8000-0123456789ab", "d0e1d2c3-0000-4000-8000-0123456789ab", { named: { revision: 1, items: 1, at: "2026-11-02T00:00:00.000Z", title: "Fix the lease menu" } });
		const candidates = await candidatesOver([stork, nameless, titled], [
			{ id: stork.sessionId!, callsign: "tawny-stork", displayName: stork.sessionId!, refs: [{ kind: "pr", id: "#4060" }] },
			{ id: "sess-egret", callsign: "gilded-egret" },
		]);
		expect(candidates).toEqual([
			{ id: stork.sessionId!, name: "tawny-stork", title: null, refs: [{ kind: "pr", id: "#4060" }, { kind: "ticket", id: "THE-6124" }], supervisor: "sess-egret" },
			{ id: "sess-egret", name: "gilded-egret", title: null, refs: [], supervisor: null },
			{ id: titled.sessionId!, name: "Fix the lease menu", title: "Fix the lease menu", refs: [], supervisor: null },
		]);
		expect(candidates.filter((candidate) => SESSION_ID.test(candidate.name))).toEqual([]);
	});

	test("an archived Worker is absent, even while its session is still listed", async () => {
		const archived = worker("sess-heron", "humble-heron", { archived: true });
		expect(await candidatesOver([archived], [{ id: "sess-heron", callsign: "humble-heron" }])).toEqual([]);
	});
});
