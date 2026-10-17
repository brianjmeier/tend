import { stationIoFixture } from "../testing/station-io";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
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
	runnerFailure,
	over = {},
}: { goal?: string; branch?: string; teams?: string[]; opening?: string; runnerFailure?: Error; over?: Partial<RosterEntry> } = {}) => {
	const fixture = stationIoFixture();
	const root = mkdtempSync(join(tmpdir(), "tend-lane-naming-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog });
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
	let nextRunnerFailure = runnerFailure;
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			prompts.push(argv[6] ?? "");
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
	const namer = createWorkflowProfile(
		{ machine: "local", repositories: [], gcloudAuth: false, tunnels: false, namingModel: MODEL, ticketTeams: teams },
		fixture.io,
	).models.naming(runner);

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
	return { clock: fixture.clock, roster, replies, prompts, renamed, say, named, tick, worker, failNext };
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
		const lane = await world({ runnerFailure: new Error("/bin/sh timed out after 45000ms.") });
		lane.replies.push({ action: "Add unread index to notifications", ticket: null, clear: true });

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
