/**
 * DAY-06's shared shapes: a friction record any station's agents file, the
 * `retrospect` request a station asks the Retrospective with, and what the
 * Retrospective publishes of the retrospectives it ran on friction.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { answerRetrospect, answerStopRetrospect, decodeFrictionRecord, decodeRetrospect, decodeRetrospectAccepted, decodeRetrospectStopped, NO_RETROSPECTS, RETROSPECT_RECORDS_AT_MOST, type FrictionRecord } from "./friction";
import { publishRetrospects, readRetrospects } from "./retrospects-file";

const RECORD: FrictionRecord = {
	id: "fr-1", station: "day", flow: "Night", step: "start", what: "The start was refused twice before it ran",
	why: "Workers refused the repository and I had to propose one by hand", evidence: [{ ref: "log:1", at: 1, headline: "Workers refused · no repository" }], by: "s-assistant", at: 2,
};

describe("a friction record", () => {
	test("reads back as written; one missing its flow, its words or its author is none", () => {
		expect(decodeFrictionRecord(JSON.parse(JSON.stringify(RECORD)))).toEqual(RECORD);
		expect(decodeFrictionRecord({ ...RECORD, step: "" })).toEqual({ ...RECORD, step: "" });
		expect(decodeFrictionRecord({ ...RECORD, flow: "" })).toBeNull();
		expect(decodeFrictionRecord({ ...RECORD, why: undefined })).toBeNull();
		expect(decodeFrictionRecord({ ...RECORD, by: 3 })).toBeNull();
		expect(decodeFrictionRecord({ ...RECORD, evidence: [{ ref: "x" }] })).toBeNull();
	});
});

describe("the retrospect request", () => {
	const asked = { station: "day", title: "Day", records: [RECORD], why: "Night refused two starts this week" };
	const fromDay = { id: "rq-1", from: { kind: "station", stationId: "day" }, input: asked } as const;

	test("names one station by its id and its title, the records and why; a shape that is not one is none", () => {
		expect(decodeRetrospect(asked)).toEqual(asked);
		expect(decodeRetrospect({ ...asked, title: "" })).toBeNull();
		expect(decodeRetrospect({ ...asked, records: [] })).toBeNull();
		expect(decodeRetrospect({ ...asked, records: Array.from({ length: RETROSPECT_RECORDS_AT_MOST + 1 }, () => RECORD) })).toBeNull();
		expect(decodeRetrospect({ ...asked, why: "" })).toBeNull();
	});

	test("the asker's request is run and answered with the run; a stranger's, a bad shape and the runner's own refusal are refused saying why", async () => {
		const ran: string[] = [];
		const runner = async (id: string) => { ran.push(id); return "run-1"; };
		expect(await answerRetrospect(fromDay, { asker: "day" }, runner)).toEqual({ result: { accepted: true, run: "run-1" } });
		expect(ran).toEqual(["rq-1"]);
		expect(await answerRetrospect({ ...fromDay, from: { kind: "station", stationId: "prs" } }, { asker: "day" }, runner)).toEqual({ refusal: "Only day asks for a retrospective on friction, on Brian's Take there." });
		expect(await answerRetrospect({ ...fromDay, input: {} }, { asker: "day" }, runner)).toMatchObject({ refusal: expect.stringContaining("names one station") });
		expect(await answerRetrospect(fromDay, { asker: "day" }, async () => { throw new Error("No program."); })).toEqual({ refusal: "No program." });
	});

	test("the answer reads back as one; anything else is none", () => {
		expect(decodeRetrospectAccepted({ accepted: true, run: "run-1" })).toEqual({ accepted: true, run: "run-1" });
		expect(decodeRetrospectAccepted({ accepted: true })).toBeNull();
	});
});

describe("stopping a retrospective — Brian's undo of its Take", () => {
	const fromDay = { id: "stop-rq-1", from: { kind: "station", stationId: "day" }, input: { request: "rq-1" } } as const;

	test("the asker's stop names the retrospect request; the run stopped is the answer; a stranger's, a bad shape and the stopper's own refusal are refused saying why", async () => {
		const stopped: string[] = [];
		const stopper = async (request: string) => { stopped.push(request); return { run: "friction-rq-1", withdrawn: ["ask:a"], allowed: [] }; };
		expect(await answerStopRetrospect(fromDay, { asker: "day" }, stopper)).toEqual({ result: { stopped: true, run: "friction-rq-1", withdrawn: ["ask:a"], allowed: [] } });
		expect(stopped).toEqual(["rq-1"]);
		expect(await answerStopRetrospect({ ...fromDay, from: { kind: "station", stationId: "prs" } }, { asker: "day" }, stopper)).toEqual({ refusal: "Only day stops a retrospective on friction, on Brian's undo there." });
		expect(await answerStopRetrospect({ ...fromDay, input: {} }, { asker: "day" }, stopper)).toMatchObject({ refusal: expect.stringContaining("names the retrospect request") });
		expect(await answerStopRetrospect(fromDay, { asker: "day" }, async () => { throw new Error("No run for rq-1."); })).toEqual({ refusal: "No run for rq-1." });
		expect(stopped).toEqual(["rq-1"]);
	});

	test("the answer reads back as one; anything else is none", () => {
		expect(decodeRetrospectStopped({ stopped: true, run: "friction-rq-1", withdrawn: ["ask:a"], allowed: ["ask:b"] })).toEqual({ stopped: true, run: "friction-rq-1", withdrawn: ["ask:a"], allowed: ["ask:b"] });
		expect(decodeRetrospectStopped({ stopped: true, run: "friction-rq-1" })).toBeNull();
		expect(decodeRetrospectStopped({ stopped: true })).toBeNull();
	});
});

describe("what the Retrospective publishes", () => {
	test("the runs it holds on friction, read back; nothing written reads as none", async () => {
		const root = await mkdtemp(join(tmpdir(), "friction-"));
		try {
			const path = join(root, "retrospects.json");
			expect(await readRetrospects(path)).toEqual(NO_RETROSPECTS);
			const published = { publishedAt: 5, runs: [{ requestId: "rq-1", run: "run-1", station: "day", session: "s-r", state: "reported" as const,
				findings: [{ id: "run-1:f0", severity: "medium" as const, subject: "Night · start", what: "Starts refused for a missing repository" }],
				improvements: [{ askId: "ask:1", stationId: "day", subject: "Propose a repository before Night starts" }] }] };
			await publishRetrospects(path, published);
			expect(await readRetrospects(path)).toEqual(published);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
