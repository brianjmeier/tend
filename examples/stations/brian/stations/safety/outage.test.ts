import { describe, expect, test } from "bun:test";

import { createOutage, type Blocked, type OutageTend } from "./outage";

const MINUTE = 60_000;
const DOWN_AT = Date.parse("2026-10-29T21:48:00.000Z");
const BUDGET: Blocked = { line: "pi tend-prs: budget (Budget has been exceeded) until 00:00Z", key: "tend-prs", remedy: "Raise or reset the budget." };
const ALERT = "Safety, the namer and Fixers' comment triage are blocked: pi tend-prs: budget (Budget has been exceeded) until 00:00Z. Raise or reset the budget.";
const BACK = "Model key tend-prs answers again (down 21:48Z–00:00Z, 132 min). Safety is reviewing again; Fixers and Reviewers are resuming.";

const made = () => {
	let now = DOWN_AT;
	const mailed: { id: string; body: string; requestId: string }[] = [];
	const filed: unknown[] = [];
	const reports: string[] = [];
	const tend: OutageTend = {
		sessions: { send: async (input) => { mailed.push({ id: input.id, body: input.body, requestId: input.requestId ?? "" }); return { delivery: input.delivery }; } } as OutageTend["sessions"],
		reports: { file: async (input) => { filed.push(input); return { machine: "local", number: filed.length, title: input.title, joined: 0 }; } },
	};
	const outage = createOutage({ stationId: "safety", clock: { now: () => now }, alertAfterMs: 15 * MINUTE, probeEveryMs: 5 * MINUTE, report: (line) => { reports.push(line); } });
	const at = (iso: string) => { now = Date.parse(iso); };
	const advance = (ms: number) => { now += ms; };
	const flush = () => outage.flush(tend);
	return { outage, mailed, filed, reports, at, advance, flush };
};

describe("a model key that answers again after an outage", () => {
	test("every session refused while it was down hears down once and back once, with the outage window and minutes", async () => {
		const { outage, mailed, filed, reports, at, advance, flush } = made();
		outage.refused("worker-a", BUDGET);
		advance(MINUTE);
		outage.turnedAway("worker-b");
		outage.turnedAway("worker-a");
		outage.refused("worker-b", BUDGET);
		outage.turnedAway("fixers-lead");
		await flush();
		expect(mailed.map((mail) => [mail.id, mail.body])).toEqual([["worker-a", ALERT], ["worker-b", ALERT], ["fixers-lead", ALERT]]);
		mailed.length = 0;
		at("2026-10-30T00:00:00.000Z");
		outage.reviewed("worker-c");
		await flush();
		expect(mailed.map((mail) => [mail.id, mail.body])).toEqual([["worker-a", BACK], ["worker-b", BACK], ["fixers-lead", BACK]]);
		expect(reports).toEqual([ALERT, BACK]);
		expect(filed).toEqual([]);
	});

	test("a second successful review sends nothing more", async () => {
		const { outage, mailed, advance, flush } = made();
		outage.refused("worker-a", BUDGET);
		outage.turnedAway("worker-b");
		advance(10 * MINUTE);
		outage.reviewed("worker-a");
		await flush();
		const sent = mailed.length;
		advance(MINUTE);
		outage.reviewed("worker-b");
		outage.reviewed(null);
		await flush();
		expect(sent).toBe(4);
		expect(mailed).toHaveLength(4);
	});

	test("two outages send two pairs, and their request ids differ", async () => {
		const { outage, mailed, advance, flush } = made();
		outage.refused("worker-a", BUDGET);
		advance(10 * MINUTE);
		outage.reviewed("worker-a");
		advance(60 * MINUTE);
		outage.refused("worker-a", BUDGET);
		advance(10 * MINUTE);
		outage.reviewed("worker-a");
		await flush();
		expect(mailed.map((mail) => mail.body.startsWith("Model key") ? "back" : "down")).toEqual(["down", "back", "down", "back"]);
		expect(new Set(mailed.map((mail) => mail.requestId)).size).toBe(4);
	});

	test("a key that goes down and up again inside one probe interval sends one pair", async () => {
		const { outage, mailed, reports, advance, flush } = made();
		outage.refused("worker-a", BUDGET);
		advance(10 * MINUTE);
		outage.reviewed("worker-b");
		advance(MINUTE);
		outage.refused("worker-a", BUDGET);
		outage.turnedAway("worker-a");
		advance(MINUTE);
		outage.reviewed("worker-b");
		await flush();
		expect(mailed.map((mail) => mail.body.startsWith("Model key") ? "back" : "down")).toEqual(["down", "back"]);
		expect(reports).toHaveLength(2);
	});

	test("Safety's page shows the back line for an hour after the key answers again", () => {
		const { outage, at, advance } = made();
		expect(outage.back()).toBeNull();
		outage.refused("worker-a", BUDGET);
		expect(outage.back()).toBeNull();
		at("2026-10-30T00:00:00.000Z");
		outage.reviewed("worker-a");
		expect(outage.alert()).toBeNull();
		expect(outage.back()).toBe(BACK);
		advance(59 * MINUTE);
		expect(outage.back()).toBe(BACK);
		advance(MINUTE);
		expect(outage.back()).toBeNull();
	});

	test("while blocked, Safety's standing answer names what blocks it, and the alert adds the remedy", () => {
		const { outage } = made();
		expect(outage.standing()).toBeNull();
		outage.refused("worker-a", BUDGET);
		expect(outage.standing()).toBe("Safety is unavailable: pi tend-prs: budget (Budget has been exceeded) until 00:00Z.");
		expect(outage.alert()).toBe(ALERT);
	});

	test("a refusal turned away with no outage open records nothing", async () => {
		const { outage, mailed, flush } = made();
		outage.turnedAway("worker-a");
		outage.reviewed("worker-a");
		await flush();
		expect(mailed).toEqual([]);
	});
});
