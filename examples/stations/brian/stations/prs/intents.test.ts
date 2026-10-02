import { describe, expect, test } from "bun:test";

import { createIntents } from "tend/kit";

import { asDrawn, projectionOf, rowKey } from "./intents";
import type { Row } from "./view";

const row = (overrides: Partial<Row> = {}): Row => ({
	number: 42,
	title: "Keep work visible",
	url: "https://github.com/acme/repo/pull/42",
	author: "reviewer-alpha",
	head: "a".repeat(40),
	branch: "reviewer-alpha/keep-work-visible",
	base: "main",
	isMine: false,
	isDraft: false,
	isMuted: false,
	isStopping: false,
	landing: null,
	pending: null,
	waits: [],
	actionError: null,
	waitingHours: 2,
	parent: null,
	stackedOn: null,
	alsoAsked: [],
	plate: "needsYou",
	laterGroup: null,
	headline: "asked you",
	headlineTone: "warn",
	headlineGate: null,
	press: "review",
	next: null,
	then: [],
	gates: [],
	question: null,
	draft: null,
	held: null,
	decision: null,
	reviewOnDesk: null,
	isReviewPublic: true,
	session: null,
	instruction: null,
	whyNot: { fix: ["not yours"], review: [] },
	land: null,
	...overrides,
});

const working = { id: "fix-42", running: true, checkout: "/tmp/42", startedAt: 1, lastActiveAt: 1 };

/** The ledger over these rows, and a press of `action` on PR `pr` answered by `answer`. */
const pressing = (rows: Row[]) => {
	const intents = createIntents<Row>(rowKey);
	intents.observe(rows);
	const press = (action: string, input: object, answer: () => Promise<object>) => intents.run(`${action}:${String((input as { pr: number }).pr)}`, action, input, projectionOf(rows)(action, input), answer);
	return { intents, press };
};

describe("optimistic PR work", () => {
	test("a Review or Fix moves to Working immediately and stays pending after the receipt, until the daemon draws it pending", async () => {
		for (const kind of ["review", "fix"] as const) {
			const original = row({ isMine: kind === "fix", whyNot: { fix: [], review: [] } });
			const { intents, press } = pressing([original]);
			const receipt = Promise.withResolvers<object>();
			const running = press(kind, { pr: 42 }, () => receipt.promise);
			expect(intents.project([original])[0]).toMatchObject({ plate: "working", pending: kind, press: null, headline: `Pending ${kind}` });
			receipt.resolve({ accepted: true });
			await running;
			intents.observe([original]);
			expect(intents.project([original])[0]).toMatchObject({ plate: "working", pending: kind });
			const drawnPending = row({ ...original, pending: kind, headline: `Pending ${kind} · CI running`, plate: "working", press: "stop" });
			intents.observe([drawnPending]);
			expect(asDrawn(intents.project([drawnPending]))[0]).toMatchObject({ headline: `Pending ${kind} · CI running`, press: null });
		}
	});

	test("a refused press rolls the row back and says why, leaving null, never undefined, in the row", async () => {
		const original = row();
		const { intents, press } = pressing([original]);
		expect(await press("review", { pr: 42 }, () => Promise.reject(new Error("GitHub said no")))).toEqual({ kind: "refused", reason: "GitHub said no" });
		const [refused] = intents.project([original]);
		expect(refused).toEqual(original);
		expect(intents.state("review:42")).toEqual({ busy: false, failure: "GitHub said no" });
		expect(Object.entries(refused!).filter(([, value]) => value === undefined)).toEqual([]);
	});

	test("authority replaces pending when a worker starts or an outcome arrives", async () => {
		const original = row();
		const first = pressing([original]);
		await first.press("review", { pr: 42 }, async () => ({}));
		const started = row({ session: { ...working, id: "review-42", startedAt: 2 } });
		first.intents.observe([started]);
		expect(first.intents.project([started])[0]).toEqual(started);

		const next = pressing([original]);
		await next.press("review", { pr: 42 }, async () => ({}));
		const drafted = row({ draft: { kind: "reviewed", head: original.head, summary: "Looks good", verdict: "APPROVE", findings: [], land: false, heldFor: ["first-time"], why: "held for your eyes" } });
		next.intents.observe([drafted]);
		expect(next.intents.project([drafted])[0]).toEqual(drafted);
	});

	test("Stop says stopping at once over a working row, Fix pressed behind it queues, and the drawn stop settles the first", async () => {
		const fixing = row({ isMine: true, plate: "working", press: "stop", headline: "fixing", session: working, whyNot: { fix: [], review: ["not theirs"] } });
		const { intents, press } = pressing([fixing]);
		const stop = Promise.withResolvers<object>();
		void press("stop", { pr: 42 }, () => stop.promise);
		expect(intents.project([fixing])[0]).toMatchObject({ plate: "working", isStopping: true, headline: "stopping", press: null });
		void press("fix", { pr: 42 }, () => new Promise(() => {}));
		expect(intents.project([fixing])[0]).toMatchObject({ pending: "fix", headline: "Pending fix" });
		stop.resolve({});
		await Promise.resolve();
		const drawnStopping = row({ ...fixing, isStopping: true, headline: "stopping", press: null });
		intents.observe([drawnStopping]);
		expect(intents.project([drawnStopping])[0]).toMatchObject({ headline: "Pending fix", pending: "fix" });
	});

	test("the Draft switch flips on the press and back on a refusal", async () => {
		const original = row({ isMine: true });
		const { intents, press } = pressing([original]);
		const refused = press("set-draft", { pr: 42, draft: true }, () => Promise.reject(new Error("GitHub refused the conversion.")));
		expect(intents.project([original])[0]!.isDraft).toBe(true);
		await refused;
		expect(intents.project([original])[0]!.isDraft).toBe(false);
		expect(intents.state("set-draft:42").failure).toBe("GitHub refused the conversion.");
	});
});
