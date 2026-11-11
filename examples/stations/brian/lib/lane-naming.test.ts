import { pricedAt } from "../testing/cheap-model";
import { stationIoFixture } from "../testing/station-io";
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLaneNaming } from "./lane-naming";
import type { ManagedCommandRunner } from "./managed-command";
import { repositoriesOf } from "./managed-repositories";
import { projectWorkers } from "./worker-projection";
import { createWorkerRoster, type RosterEntry } from "./worker-roster";
import type { WorkerTend } from "./worker-tend";
import { createWorkflowProfile } from "./workflow-profile";

const HOUR = 60 * 60 * 1000;
const MODEL = "litellm/fireworks/global/deepseek-v4-1-flash";
const catalog = repositoriesOf(["example-org/monorepo"]);

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

type Reply = { action: string; ticket?: string | null; clear: boolean };

const world = async ({
	goal = "interactive",
	branch,
	teams = ["THE"],
	opening = "Help me with the notifications work",
	over = {},
}: { goal?: string; branch?: string; teams?: string[]; opening?: string; over?: Partial<RosterEntry> } = {}) => {
	const fixture = stationIoFixture();
	const root = mkdtempSync(join(tmpdir(), "tend-lane-naming-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } });
	const entry: RosterEntry = {
		slot: "slot-1", sessionId: "sess-1", role: "frontline", origin: { kind: "user" },
		supervisor: null, root: "slot-1", goal,
		workspace: branch === undefined ? { mode: "conversation" } : { mode: "isolated", cwd: "/clones/slot-1/checkout", repository: "monorepo", branch },
		...over,
	} as RosterEntry;
	await roster.mutate(() => ({ entries: [entry], result: undefined }));

	const items: unknown[] = [];
	let revision = 0;
	const say = (role: "user" | "assistant", text: string) => {
		items.push({ item: { role, parts: [{ kind: "text", text }] } });
		revision += 1;
	};
	say("user", opening);
	say("assistant", "On it.");

	const replies: Reply[] = [];
	const prompts: string[] = [];
	let nextRunnerFailure: Error | undefined;
	let nextExit: { exitCode: number; stderr: string } | undefined;
	const calls: (readonly string[])[] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			calls.push(argv);
			prompts.push(argv[6] ?? "");
			if (nextExit !== undefined) {
				const exit = nextExit;
				nextExit = undefined;
				return { ...exit, stdout: "" };
			}
			if (nextRunnerFailure !== undefined) {
				const failure = nextRunnerFailure;
				nextRunnerFailure = undefined;
				throw failure;
			}
			const reply = replies.shift();
			if (reply === undefined) throw new Error("The namer was asked with no reply queued.");
			return { exitCode: 0, stdout: `${JSON.stringify(reply)}\n`, stderr: "" };
		},
	};
	const profile = createWorkflowProfile(
		{ machine: "local", repositories: [], gcloudAuth: false, tunnels: false, namingModel: MODEL, ticketTeams: teams },
		fixture.io,
	);
	const namer = profile.models.naming(profile.models.cheap(runner, pricedAt([MODEL])));

	const renamed: string[] = [];
	const tend = {
		sessions: {
			transcript: async () => ({ items: [...items] }),
			identity: async () => ({ identityRevision: renamed.length, displayName: renamed.at(-1) ?? "worker:slot-1", subtitle: null, refs: [] }),
			rename: async (_id: string, identity: { displayName: string }) => { renamed.push(identity.displayName); },
		},
	} as unknown as WorkerTend;
	const sessions = () => [{
		id: "sess-1", displayName: "worker:slot-1", alive: true,
		conversation: { status: "idle", revision, epoch: 1, pendingRequests: 0 },
	}] as never[];
	const { nameOneLane } = createLaneNaming({
		roster,
		now: () => new Date(fixture.clock.now()).toISOString(),
		namerFor: () => namer,
	});
	const named = async () => nameOneLane(tend, new Map(sessions().map((session: any) => [session.id, session])), await roster.entries());
	const tick = async () => {
		const failure = await named();
		if (failure !== undefined) throw new Error(failure);
	};
	const worker = async () => projectWorkers(await roster.entries(), sessions()).workers[0]!;
	const failNext = (error: Error) => { nextRunnerFailure = error; };
	const exitNext = (exit: { exitCode: number; stderr: string }) => { nextExit = exit; };
	return { clock: fixture.clock, roster, replies, prompts, calls, renamed, say, named, tick, worker, failNext, exitNext };
};

describe("a Worker's name", () => {
	test("a clear goal names the Worker once: the model's concrete action is the name, and it never changes again", async () => {
		const lane = await world();
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });

		await lane.tick();
		expect(lane.renamed).toEqual(["Add unread index to notifications"]);
		expect((await lane.worker()).ticket).toBeUndefined();

		lane.say("user", "Now let's also rename the table");
		await lane.clock.advance(3 * HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);
		expect(lane.renamed).toEqual(["Add unread index to notifications"]);
	});

	test("a Pi timeout names the Worker from its opening ask for now, says why, then asks again after new speech and the cooldown", async () => {
		const lane = await world();
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });
		lane.failNext(new Error("/bin/sh timed out after 45000ms."));

		expect(await lane.named()).toBe("Worker naming is provisional for slot-1: The namer's pi call failed: /bin/sh timed out after 45000ms.");
		expect(lane.renamed).toEqual(["Help me with the notifications work"]);
		const named = (await lane.roster.entries())[0]!.named!;
		expect(named).toMatchObject({ title: "Help me with the notifications work", items: 2, policy: 3 });
		expect((await lane.roster.entries())[0]!.named?.settled).toBeUndefined();

		await lane.clock.advance(HOUR + 1_000);
		expect(lane.clock.now()).toBe(Date.parse(named.at) + HOUR + 1_000);
		lane.say("user", "Also cover the retry edge");
		await lane.tick();
		expect(lane.prompts).toHaveLength(2);
		expect(lane.renamed).toEqual(["Help me with the notifications work", "Add unread index to notifications"]);
	});

	test("a Pi timeout on a Worker the model already named keeps that name and says why", async () => {
		const lane = await world();
		lane.replies.push({ action: "Explore notifications", ticket: null, clear: false });
		await lane.tick();
		expect(lane.renamed).toEqual(["Explore notifications"]);
		await lane.clock.advance(HOUR + 1_000);
		lane.say("user", "Also cover the retry edge");
		lane.failNext(new Error("/bin/sh timed out after 45000ms."));
		expect(await lane.named()).toBe("Worker naming is provisional for slot-1: The namer's pi call failed: /bin/sh timed out after 45000ms.");
		expect(lane.renamed).toEqual(["Explore notifications"]);
	});

	test("a provider's 429 reads as plain words, without Pi's terminal notifications, and the name stays provisional until the next try", async () => {
		const notify = "\u0007\u001b]777;notify;Pi;Ready for input\u0007";
		const lane = await world();
		lane.exitNext({
			exitCode: 1,
			stderr: `${notify.repeat(4)}429: {"message":"ExceededBudget: Key over 7d budget. Spend=$2000.0030, Limit=$2000.00","type":"budget_exceeded","param":null,"code":"429"}\n`,
		});
		lane.failNext(new Error("Claude Code is over its usage limit."));
		expect(await lane.named()).toBe(
			"Worker naming is provisional for slot-1: The namer's pi call exited 1: the model provider answered 429 (budget exceeded): ExceededBudget: Key over 7d budget. Spend=$2000.0030, Limit=$2000.00; claude-haiku-5-5 through Claude Code failed: Claude Code is over its usage limit.",
		);
		expect(lane.renamed).toEqual(["Help me with the notifications work"]);
		expect((await lane.roster.entries())[0]!.named?.settled).toBeUndefined();

		await lane.clock.advance(HOUR + 1_000);
		lane.say("user", "Also cover the retry edge");
		lane.exitNext({ exitCode: 1, stderr: `${notify}429: {"error":{"message":"Rate limit reached for requests","type":"rate_limit_error"}}\n` });
		expect(await lane.named()).toBe(
			"Worker naming is provisional for slot-1: The namer's pi call exited 1: the model provider answered 429 (rate limited): Rate limit reached for requests",
		);

		await lane.clock.advance(HOUR + 1_000);
		lane.say("user", "And the docs");
		lane.exitNext({ exitCode: 2, stderr: `${notify}\u001b[31mNo model matches "luna"\u001b[0m\n` });
		expect(await lane.named()).toBe('Worker naming is provisional for slot-1: The namer\'s pi call exited 2: No model matches "luna"');
	});

	test("the namer asks pi headless: no extensions, skills, AGENTS files or tools ride along", async () => {
		const lane = await world();
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });
		await lane.tick();
		const directory = mkdtempSync(join(tmpdir(), "tend-namer-pi-"));
		garbage.push(directory);
		writeFileSync(join(directory, "pi"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
		chmodSync(join(directory, "pi"), 0o700);
		const spawned = Bun.spawnSync([...lane.calls[0]!], { env: { PATH: `${directory}:/usr/bin:/bin`, HOME: directory } });
		const args = spawned.stdout.toString().trim().split("\n");
		expect(args.slice(0, 8)).toEqual(["-p", "--no-session", "--no-prompt-templates", "--no-extensions", "--no-skills", "--no-context-files", "--no-tools", "--model"]);
	});

	test("an unclear goal is asked again each hour while the Worker grows, and the asking stops once the goal is clear", async () => {
		const lane = await world();
		lane.replies.push({ action: "Explore notifications", ticket: null, clear: false });
		await lane.tick();
		expect(lane.renamed).toEqual(["Explore notifications"]);

		lane.say("user", "Let's add an index for unread rows");
		await lane.clock.advance(HOUR / 2);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);

		await lane.clock.advance(HOUR / 2);
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });
		await lane.tick();
		expect(lane.prompts).toHaveLength(2);
		expect(lane.renamed).toEqual(["Explore notifications", "Add unread index to notifications"]);

		lane.say("user", "And a migration test");
		await lane.clock.advance(5 * HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(2);
	});

	test("an hour with nothing new said asks no model and waits for the next hour", async () => {
		const lane = await world();
		lane.replies.push({ action: "Look into notifications", ticket: null, clear: false });
		await lane.tick();
		await lane.clock.advance(HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);

		lane.say("user", "Make it the unread index");
		await lane.clock.advance(HOUR);
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });
		await lane.tick();
		expect(lane.renamed.at(-1)).toBe("Add unread index to notifications");
	});

	test("a ticket in the branch name heads the name, is the Worker's ticket, and settles it without asking the model for the id", async () => {
		const lane = await world({ branch: "brian/the-4325-notifications-schema" });
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: false });

		await lane.tick();
		expect(lane.prompts[0]).toContain('"THE-4325" — already known');
		expect(lane.renamed).toEqual(["THE-4325 Add unread index to notifications"]);
		expect((await lane.worker()).ticket).toBe("THE-4325");

		lane.say("user", "More work");
		await lane.clock.advance(2 * HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);
	});

	test("a ticket in the delegated goal or the opening ask is read without the model; a lookalike outside the configured teams is not a ticket", async () => {
		const delegated = await world({ goal: "Finish THE-88: notifications unread index" });
		delegated.replies.push({ action: "Add unread index to notifications", clear: true });
		await delegated.tick();
		expect(delegated.renamed).toEqual(["THE-88 Add unread index to notifications"]);

		const asked = await world({ opening: "Bump the GPT-5 client for https://linear.app/example/issue/THE-12/bump-client" });
		asked.replies.push({ action: "Bump the GPT-5 client", ticket: null, clear: false });
		await asked.tick();
		expect((await asked.worker()).ticket).toBe("THE-12");

		const lookalike = await world({ opening: "Bump the GPT-5 client" });
		lookalike.replies.push({ action: "Bump the GPT-5 client", ticket: "GPT-5", clear: false });
		await lookalike.tick();
		expect(lookalike.renamed).toEqual(["Bump the GPT-5 client"]);
		expect((await lookalike.worker()).ticket).toBeUndefined();
	});

	test("a ticket only the model infers is taken when it has a ticket's shape, and settles the name", async () => {
		const lane = await world({ opening: "Pick up the notifications schema ticket, the one for unread rows (four three two five)" });
		lane.replies.push({ action: "Add unread index to notifications", ticket: "THE-4325", clear: false });
		await lane.tick();
		expect(lane.renamed).toEqual(["THE-4325 Add unread index to notifications"]);
		expect((await lane.worker()).ticket).toBe("THE-4325");

		lane.say("user", "More");
		await lane.clock.advance(2 * HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);
	});

	test("a Worker that has ended is never asked again, settled or not", async () => {
		const lane = await world();
		lane.replies.push({ action: "Explore notifications", ticket: null, clear: false });
		await lane.tick();
		await lane.roster.patch("slot-1", (entry) => ({ ...entry, archived: true }));
		lane.say("user", "More");
		await lane.clock.advance(2 * HOUR);
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);
	});

	test("a Worker named under the old policy is renamed once into the new shape, then settles", async () => {
		const lane = await world({
			branch: "brian/the-4325-notifications-schema",
			over: { named: { revision: 2, items: 2, at: "2026-10-01T00:00:00.000Z", title: "Notifications schema work", policy: 2 } },
		});
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: false });
		await lane.tick();
		expect(lane.renamed).toEqual(["THE-4325 Add unread index to notifications"]);
		await lane.clock.advance(2 * HOUR);
		lane.say("user", "More");
		await lane.tick();
		expect(lane.prompts).toHaveLength(1);
	});
});
