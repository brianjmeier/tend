import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentCaller } from "tend/testing";

import { BOARD_HELPERS } from "./board-helpers";
import { createLead, handOn, leadPolicyOf, namesSubject, readSession, speakable, wordsOf } from "./lead";
import { NO_MONITORS } from "../testing/monitors";
import { USAGE_LIMIT_LINE } from "./usage-limit-guidance";
import { SCHEDULED_SEND_GRANTS } from "./scheduled-send-words";

const said = (role: "user" | "agent", text: string) => ({ item: { role, parts: [{ kind: "text" as const, text }] } });
const mail = (text: string) => said("user", `[tend mail]\nfrom station prs · message 3\n\n${text}`);

const DESK_WATCH = { root: "/no-watches", facts: { subject: "card", facts: { side: { means: "which side is up", values: ["up", "down"] } }, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" };
const DESK = { station: "desk", name: "Desk lead", ref: "desk-lead", seat: null, actions: ["poke", "tidy"], extraActions: [], skill: { who: "his desk", reads: ["`actions.desk.look`"], presses: ["`actions.desk.poke`"], rules: [], monitors: [] }, watch: DESK_WATCH, monitors: NO_MONITORS };
const lead = createLead(DESK);
const SKILL = lead.skill;

const named = (label: string, ...names: string[]) => ({ label, names, reserved: null });

test("every lead holds its own timers: wakeAt, listMonitors and removeMonitor are in its grant and its skill", () => {
	expect(lead.grants("lead-1")[0]!.operations).toEqual(expect.arrayContaining(["actions.desk.wakeAt", "actions.desk.listMonitors", "actions.desk.removeMonitor"]));
	expect(SKILL).toContain("`actions.desk.wakeAt` with `{name, at?, everyMinutes?, description?}`");
	expect(SKILL).toContain("Never start a script or a background process to wake yourself.");
});

describe("a lead is one conversation its station owns", () => {
	test("its ref marks it, and only the session wearing it is the lead", () => {
		const sessions = [{ id: "lead-1", refs: lead.refs() }, { id: "worker", refs: [{ kind: "pr", id: "#412" }] }];
		expect(lead.isLead(sessions[0]!)).toBe(true);
		expect(lead.isLead(sessions[1]!)).toBe(false);
		expect(lead.leadOf(agentCaller("lead-1"), sessions)).toBe("lead-1");
		expect(lead.leadOf(agentCaller("worker"), sessions)).toBeNull();
		expect(lead.leadOf({ kind: "user" }, sessions)).toBeNull();
	});

	test("the daemon's word on the refs a caller wears marks it the lead even when it is not among the sessions read", () => {
		expect(lead.leadOf(Object.assign(agentCaller("lead-1"), { stationId: "desk", refs: lead.refs() }), [])).toBe("lead-1");
		expect(lead.leadOf(Object.assign(agentCaller("elsewhere"), { stationId: "workers", refs: lead.refs() }), [])).toBeNull();
		expect(lead.leadOf(Object.assign(agentCaller("worker"), { stationId: "desk", refs: [{ kind: "workers-lead", id: "lead" }] }), [])).toBeNull();
	});

	test("it holds its station's presses and the board helpers, and draws and comments on its own board", () => {
		expect(lead.grants("lead-1")).toEqual([
			{ operations: ["poke", "tidy", "watch", "unwatch", "wakeAt", "listMonitors", "removeMonitor", ...BOARD_HELPERS].map((action) => `actions.desk.${action}`).concat(SCHEDULED_SEND_GRANTS), resources: ["@action"] },
			{ operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: ["lead-1"] },
			{ operations: ["sessions.await"], resources: ["@tool"] },
			{ operations: ["board.patch", "board.read", "board.comments.list", "board.comments.reply", "board.comments.resolve"], resources: ["@tool", "lead-1"] },
		]);
	});

	const sessionsFake = (spawned: unknown[], archived: string[] = [], restarted: string[] = []) => ({
		spawn: async (input: unknown) => { spawned.push(input); return { id: `lead-new-${spawned.length}` }; },
		archive: async (id: string) => { archived.push(id); },
		restart: async (id: string) => { restarted.push(id); },
		await: async () => ({ kind: "timeout" as const }),
		restore: async () => { throw new Error("is not in the archive"); },
	});
	const grantsFake = (minted: unknown[]) => ({ mint: async (input: unknown) => { minted.push(input); return { id: `g-${minted.length}` }; } });
	const clone = async () => "/clones/lead";

	test("opening finds the one already standing, else spawns it in the station's clone, carrying its skill and no first message", async () => {
		const spawned: unknown[] = [];
		const minted: unknown[] = [];
		const tend = { sessions: sessionsFake(spawned), grants: grantsFake(minted) } as never;
		expect(await lead.open(tend, [], clone)).toEqual({ sessionId: "lead-new-1" });
		expect(spawned).toEqual([{ displayName: "Desk lead", refs: [{ kind: "desk-lead", id: "lead" }], conversation: { keepAlive: false, cwd: "/clones/lead", skills: { "desk-lead": SKILL } } }]);
		expect(await lead.open(tend, [{ id: "lead-1", refs: lead.refs() }], clone)).toEqual({ sessionId: "lead-1" });
		expect(spawned).toHaveLength(1);
	});

	test("a lead's skill says once that Tend moves it on a usage limit and back at the reset", () => {
		expect(createLead(DESK).skill.split(USAGE_LIMIT_LINE)).toHaveLength(2);
	});

	test("a lead given a caveman voice carries it beside its own skill", async () => {
		const spawned: unknown[] = [];
		const voiced = createLead({ ...DESK, voice: { caveman: "voice" } });
		await voiced.open({ sessions: sessionsFake(spawned), grants: grantsFake([]) } as never, [], clone);
		expect(spawned).toMatchObject([{ conversation: { skills: { caveman: "voice", "desk-lead": voiced.skill } } }]);
	});

	test("its presses on the person's own actions are delegated by a user grant the station mints, once per session and action list", async () => {
		const minted: unknown[] = [];
		const lead = createLead(DESK);
		const tend = { sessions: sessionsFake([]), grants: grantsFake(minted) } as never;
		await lead.open(tend, [], clone);
		await lead.authorize(tend, "lead-new-1");
		await lead.tick(tend, [{ id: "lead-new-1", refs: lead.refs() }, { id: "worker" }]);
		expect(minted).toEqual([lead.userGrant("lead-new-1")]);
		expect(lead.userGrant("lead-new-1")).toEqual({ sessionId: "lead-new-1", for: "user", resources: ["@action"], operations: ["actions.desk.poke", "actions.desk.tidy"], epoch: expect.stringMatching(/^lead-[0-9a-z]+$/) });
		await lead.tick(tend, [{ id: "lead-2", refs: lead.refs() }]);
		expect(minted).toHaveLength(2);
	});

	test("a lead still wearing the shared leads ref takes it off on the next tick, and one without it is left alone", async () => {
		const renames: unknown[] = [];
		const sessions = {
			identity: async () => ({ identityRevision: 3, displayName: "Desk lead", subtitle: null, refs: [{ kind: "desk-lead", id: "lead" }, { kind: "leads", id: "lead" }] }),
			rename: async (id: string, rename: unknown) => { renames.push({ id, rename }); },
		};
		const tend = { sessions, grants: grantsFake([]) } as never;
		await lead.tick(tend, [{ id: "lead-old", refs: [{ kind: "desk-lead" }, { kind: "leads" }] }]);
		expect(renames).toEqual([{ id: "lead-old", rename: { displayName: "Desk lead", subtitle: null, refs: [{ kind: "desk-lead", id: "lead" }], expectedIdentityRevision: 3 } }]);
		await lead.tick(tend, [{ id: "lead-new", refs: lead.refs() }]);
		expect(renames).toHaveLength(1);
	});

	test("a lead still wearing the retired station-leads ref loses it", async () => {
		const renames: unknown[] = [];
		const sessions = {
			identity: async () => ({ identityRevision: 4, displayName: "Desk lead", subtitle: null, refs: [{ kind: "desk-lead", id: "lead" }, { kind: "station-leads", id: "lead" }] }),
			rename: async (id: string, rename: unknown) => { renames.push({ id, rename }); },
		};
		const tend = { sessions, grants: grantsFake([]) } as never;
		await lead.tick(tend, [{ id: "lead-old", refs: [{ kind: "desk-lead" }, { kind: "station-leads" }] }]);
		expect(renames).toEqual([{ id: "lead-old", rename: { displayName: "Desk lead", subtitle: null, refs: [{ kind: "desk-lead", id: "lead" }], expectedIdentityRevision: 4 } }]);
	});

	test("reset starts the standing lead over in its own session, so its board stays; with none standing it opens a fresh one", async () => {
		const spawned: unknown[] = [];
		const archived: string[] = [];
		const restarted: string[] = [];
		const minted: unknown[] = [];
		const tend = { sessions: sessionsFake(spawned, archived, restarted), grants: grantsFake(minted) } as never;
		expect(await lead.reset(tend, [{ id: "lead-1", refs: lead.refs() }, { id: "worker" }], clone)).toEqual({ sessionId: "lead-1" });
		expect(restarted).toEqual(["lead-1"]);
		expect(archived).toEqual([]);
		expect(spawned).toEqual([]);
		expect(await lead.reset(tend, [{ id: "worker" }], clone)).toEqual({ sessionId: "lead-new-1" });
		expect(spawned).toHaveLength(1);
		expect(restarted).toEqual(["lead-1"]);
	});

	test("its skill names itself, says when to load it, and carries the station's reads and presses", () => {
		expect(SKILL).toMatch(/^---\nname: desk-lead\ndescription: .+\n---\n/);
		expect(SKILL).toContain("`actions.desk.look`");
		expect(SKILL).toContain("`actions.desk.poke`");
		expect(SKILL).toContain("Act only when Brian tells you to");
		expect(SKILL).toContain("on your own board");
	});
});

describe("Brian's word", () => {
	test("is every message he typed in this conversation: the lead's own words and mail are not his", () => {
		expect(wordsOf([said("user", "push 412"), said("agent", "Pushing 412."), mail("CI went green on 418")])).toEqual(["push 412"]);
		expect(wordsOf([said("user", "post 3462"), said("user", "and then 418")])).toEqual(["post 3462", "and then 418"]);
		expect(wordsOf([said("agent", "hello")])).toEqual([]);
	});

	test("once the conversation started over, only what he said since counts", () => {
		const startedOver = { item: { role: "note" as const, parts: [{ kind: "note" as const, text: "Started over", note: "restart" as const }] } };
		expect(wordsOf([said("user", "push 412"), startedOver, said("user", "post 3462")])).toEqual(["post 3462"]);
		expect(wordsOf([said("user", "push 412"), startedOver])).toEqual([]);
	});

	test("a name counts only whole, in any case, with or without its @ or #", () => {
		expect(namesSubject("push #412 please", ["412"])).toBe(true);
		expect(namesSubject("tell @amber-otter to rebase", ["amber-otter"])).toBe(true);
		expect(namesSubject("Amber-Otter, then", ["amber-otter"])).toBe(true);
		expect(namesSubject("push 4120", ["412"])).toBe(false);
		expect(namesSubject("push 1412", ["412"])).toBe(false);
		expect(namesSubject("amber-otters", ["amber-otter"])).toBe(false);
		expect(namesSubject("the one on THE-123", ["THE-123", "123"])).toBe(true);
	});

	test("naming the subject makes the press Brian's own, and the lead may speak its own words there, unmarked", () => {
		const hand = handOn(named("#412", "412"), ["412 and 418 can go"]);
		expect(hand).toEqual({ kind: "user", reserved: null });
		expect(speakable(hand, "rebase onto main")).toBe("rebase onto main");
	});

	test("a subject he named earlier in the conversation still counts after later messages that do not name it", () => {
		expect(handOn(named("#3846", "3846"), ["review 3846 against the ADR", "and keep it short"]).kind).toBe("user");
	});

	test("a conversation in which he never named the subject refuses", () => {
		expect(() => handOn(named("#412", "412"), ["push 418", "then 420"])).toThrow("Brian has not named #412 in this conversation");
		expect(() => handOn(named("#412", "412"), [])).toThrow("Brian has not named #412 in this conversation");
	});

	test("on a subject the station reserves, the lead stays an agent and its words are refused with the station's reason", () => {
		const hand = handOn({ label: "#7", names: ["7"], reserved: "#7 is an ADR." }, ["push 7"]);
		expect(hand.kind).toBe("agent");
		expect(() => speakable(hand, "ship it")).toThrow("#7 is an ADR.");
	});

	test("the hand asks the lead's transcript only when the lead calls; anyone else keeps its own hand", async () => {
		const reads: string[] = [];
		const sessions = { transcript: async ({ id }: { id: string }) => { reads.push(id); return { items: [said("user", "close 412")] }; } };
		const board = [{ id: "lead-1", refs: lead.refs() }, { id: "worker" }];
		const subject = () => named("#412", "412");
		expect((await lead.hand(sessions, { kind: "user" }, board, null, subject, "user")).kind).toBe("user");
		expect((await lead.hand(sessions, agentCaller("worker"), board, null, subject, "agent")).kind).toBe("agent");
		expect(reads).toEqual([]);
		expect((await lead.hand(sessions, agentCaller("lead-1"), board, null, subject, "agent")).kind).toBe("user");
		expect(reads).toEqual(["lead-1"]);
	});

	test("a lead call the checker admitted is Brian's hand without its own word test; a reserved subject stays the agent's", async () => {
		const reads: string[] = [];
		const sessions = { transcript: async ({ id }: { id: string }) => { reads.push(id); return { items: [said("user", "the one I mentioned yesterday")] }; } };
		const board = [{ id: "lead-1", refs: lead.refs() }];
		const checked = { reason: "Brian asked about it yesterday." };
		const hand = await lead.hand(sessions, agentCaller("lead-1"), board, checked, () => named("#412", "412"), "agent");
		expect(hand.kind).toBe("user");
		expect(speakable(hand, "rebase")).toBe("rebase");
		expect((await lead.hand(sessions, agentCaller("lead-1"), board, checked, () => ({ label: "#7", names: ["7"], reserved: "#7 is an ADR." }), "agent")).kind).toBe("agent");
		expect(reads).toEqual([]);
	});
});

describe("what a lead's presses tell the checker", () => {
	test("each press the lead holds says, to calls from the lead alone, it acts with Brian's hand only on what he asked about in the lead conversation; other actions say nothing", () => {
		const action = { description: "d", input: {}, run: () => ({}) };
		const policed = lead.policed({ poke: action, tidy: action, look: action });
		expect(policed.poke!.policy).toEqual({ callerRef: lead.spec.ref, words: leadPolicyOf("Desk lead") });
		expect(policed.tidy!.policy?.words).toContain("in any of his messages to the Desk lead, not only the newest");
		expect(policed.look).not.toHaveProperty("policy");
	});
});

describe("reading one session", () => {
	const tend = (calls: unknown[]) => ({
		board: { read: async (input: unknown) => { calls.push(["board", input]); return { boards: { pr: { revision: 1, shapes: [] } } }; } },
		sessions: { transcript: async (input: unknown) => { calls.push(["transcript", input]); return { items: [] }; } },
	}) as never;

	test("is its boards and a page of its transcript, paged like the composer's history", async () => {
		const calls: unknown[] = [];
		expect(await readSession(tend(calls), "w-1", {})).toEqual({ boards: { pr: { revision: 1, shapes: [] } }, transcript: { items: [] } } as never);
		await readSession(tend(calls), "w-1", { read: "older", cursor: "c-1" });
		await readSession(tend(calls), "w-1", { read: "content", contentId: "x", offset: 4 });
		expect(calls).toEqual([
			["board", { session: "w-1" }], ["transcript", { id: "w-1" }],
			["board", { session: "w-1" }], ["transcript", { id: "w-1", read: "older", cursor: "c-1" }],
			["transcript", { id: "w-1", read: "content", contentId: "x", offset: 4 }],
		]);
	});

	test("a page read without its cursor, or a content read without its id, refuses", async () => {
		await expect(readSession(tend([]), "w-1", { read: "newer" })).rejects.toThrow("cursor");
		await expect(readSession(tend([]), "w-1", { read: "content" })).rejects.toThrow("content id");
	});
});


describe("a press the lead makes runs the station's own press, as Brian", () => {
	const board = [{ id: "lead-1", refs: lead.refs() }, { id: "worker" }];
	const tendSaying = (...words: string[]) => ({ sessions: { transcript: async () => ({ items: words.map((word) => said("user", word)) }) } }) as never;
	type Input = { id: string; text: string };
	const seen: { input: Input; caller: unknown }[] = [];
	const run = async (_tend: unknown, input: Input, ctx: { caller: unknown }) => { seen.push({ input, caller: ctx.caller }); return "ran"; };
	const subjectOf = (input: Input) => [named(`@${input.id}`, input.id)];
	const ctxOf = (caller: unknown, checked: { reason: string } | null = null) => ({ caller, sessions: board, checked }) as never;

	test("anyone but the lead reaches the press untouched, its input and caller as they came", async () => {
		seen.length = 0;
		const press = lead.press(run, subjectOf);
		expect(await press(tendSaying("nothing"), { id: "amber", text: "hi" }, ctxOf(agentCaller("worker")))).toBe("ran");
		expect(seen).toEqual([{ input: { id: "amber", text: "hi" }, caller: agentCaller("worker") }]);
	});

	test("the lead on Brian's word reaches it as the person, its input as it came", async () => {
		seen.length = 0;
		await lead.press(run, subjectOf)(tendSaying("tell amber to push"), { id: "amber", text: "push it" }, ctxOf(agentCaller("lead-1")));
		expect(seen).toEqual([{ input: { id: "amber", text: "push it" }, caller: { kind: "user" } }]);
	});

	test("the lead on a name Brian gave earlier in the conversation still reaches it as the person", async () => {
		seen.length = 0;
		await lead.press(run, subjectOf)(tendSaying("tell amber to push", "and keep it short"), { id: "amber", text: "push it" }, ctxOf(agentCaller("lead-1")));
		expect(seen).toEqual([{ input: { id: "amber", text: "push it" }, caller: { kind: "user" } }]);
	});

	test("the lead on a call the checker admitted reaches it as the person, with no word test of its own", async () => {
		seen.length = 0;
		await lead.press(run, subjectOf)(tendSaying("the one from yesterday"), { id: "amber", text: "push it" }, ctxOf(agentCaller("lead-1"), { reason: "Brian asked for it yesterday." }));
		expect(seen).toEqual([{ input: { id: "amber", text: "push it" }, caller: { kind: "user" } }]);
	});

	test("on a daemon that predates the gate (no checked at all), the lead still needs his word", async () => {
		seen.length = 0;
		const older = { caller: agentCaller("lead-1"), sessions: board } as never;
		await expect(lead.press(run, subjectOf)(tendSaying("tell heron"), { id: "amber", text: "x" }, older)).rejects.toThrow("Brian has not named @amber");
		expect(seen).toEqual([]);
	});

	test("the lead without his word is refused before the press runs", async () => {
		seen.length = 0;
		await expect(lead.press(run, subjectOf)(tendSaying("tell heron"), { id: "amber", text: "x" }, ctxOf(agentCaller("lead-1")))).rejects.toThrow("Brian has not named @amber");
		expect(seen).toEqual([]);
	});

	test("reading and organizing run as the person with no name needed; anyone else keeps their own caller", async () => {
		seen.length = 0;
		await lead.asPerson(run)(tendSaying(""), { id: "folder", text: "" }, ctxOf(agentCaller("lead-1")));
		await lead.asPerson(run)(tendSaying(""), { id: "folder", text: "" }, ctxOf(agentCaller("worker")));
		expect(seen.map((entry) => entry.caller)).toEqual([{ kind: "user" }, agentCaller("worker")]);
	});
});

describe("one lead mailing another", () => {
	const roots: string[] = [];
	afterEach(async () => {
		for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
	});

	const standing = async () => {
		const root = await mkdtemp(join(tmpdir(), "tend-lead-talk-back-"));
		roots.push(root);
		const listener = createLead({ ...DESK, watch: { ...DESK_WATCH, root } });
		const mailbox: { id: string; revision: number; from: { kind: "agent"; sessionId: string }; body: string; createdAt: string }[] = [];
		const sent: { id: string; body: string; tags?: string[] }[] = [];
		const peers = { current: [{ id: "lead-a", archived: false }, { id: "lead-b", archived: false }] };
		const tend = {
			sessions: {
				peers: async () => ({ sessions: peers.current }),
				messages: async ({ afterRevision }: { afterRevision?: number }) => ({ messages: mailbox.filter((mail) => mail.revision > (afterRevision ?? 0)), nextRevision: mailbox.length }),
				transcript: async () => ({ revision: transcript.revision, items: transcript.rows.map(({ role, text }) => ({ item: { role, parts: [{ kind: "text", text }] } })) }),
				send: async (input: { id: string; body: string; tags?: string[] }) => { sent.push(input); },
			},
		} as never;
		const transcript = { revision: 0, rows: [] as { role: "user" | "agent"; text: string }[] };
		const session = (status: "running" | "idle", revision: number) => [{ id: "lead-b", displayName: "Desk lead", alive: true, inputRevision: mailbox.length, refs: listener.refs(), conversation: { program: "pi", status, revision, epoch: 1, pendingRequests: 0 } }] as never;
		const mail = (from: string, body: string) => mailbox.push({ id: `m-${mailbox.length + 1}`, revision: mailbox.length + 1, from: { kind: "agent", sessionId: from }, body, createdAt: "2026-10-15T12:00:00.000Z" });
		return { listener, tend, session, mail, sent, transcript, peers };
	};

	test("the lead mailed hears the other's reply once, when it next rests, as talk-back", async () => {
		const s = await standing();
		await s.listener.passTalkBack(s.tend, s.session("idle", 1));
		s.mail("lead-a", "Which Worker has PR #3958?");
		await s.listener.passTalkBack(s.tend, s.session("running", 2));
		expect(s.sent).toEqual([]);
		s.transcript.revision = 5;
		s.transcript.rows = [
			{ role: "user", text: "[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session called-a · message 1\nWhich Worker has PR #3958?" },
			{ role: "agent", text: "Session amber-otter holds it." },
		];
		await s.listener.passTalkBack(s.tend, s.session("idle", 5));
		await s.listener.passTalkBack(s.tend, s.session("idle", 5));
		expect(s.sent).toHaveLength(1);
		expect(s.sent[0]).toMatchObject({ id: "lead-a", tags: ["talk-back"] });
		expect(s.sent[0]!.body).toContain("Session amber-otter holds it.");
	});

	test("a station lead mailed by a project lead hears its reply as talk-back, the project lead standing in the leads ref", async () => {
		const s = await standing();
		s.peers.current = [{ id: "project-lead-p1", archived: false }, { id: "lead-b", archived: false }];
		await s.listener.passTalkBack(s.tend, s.session("idle", 1));
		s.mail("project-lead-p1", "Is anyone on the digest?");
		await s.listener.passTalkBack(s.tend, s.session("running", 2));
		s.transcript.revision = 5;
		s.transcript.rows = [
			{ role: "user", text: "[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session called-p · message 1\nIs anyone on the digest?" },
			{ role: "agent", text: "Amber-otter has it." },
		];
		await s.listener.passTalkBack(s.tend, s.session("idle", 5));
		expect(s.sent).toHaveLength(1);
		expect(s.sent[0]).toMatchObject({ id: "project-lead-p1", tags: ["talk-back"] });
	});

	test("mail from a session that is not another lead asks for no reply", async () => {
		const s = await standing();
		await s.listener.passTalkBack(s.tend, s.session("idle", 1));
		s.mail("worker-x", "Status?");
		await s.listener.passTalkBack(s.tend, s.session("running", 2));
		s.transcript.revision = 5;
		s.transcript.rows = [{ role: "agent", text: "Fine." }];
		await s.listener.passTalkBack(s.tend, s.session("idle", 5));
		expect(s.sent).toEqual([]);
	});
});
