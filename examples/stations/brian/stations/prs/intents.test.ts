import { describe, expect, test } from "bun:test";

import { createIntents } from "tend/kit";

import { asDrawn, projectionOf, rowKey } from "./intents";
import { placed, VERB, type Decision, type Row } from "./view";

const row = (overrides: Partial<Row> = {}): Row => ({
	number: 42,
	title: "Keep work visible",
	url: "https://github.com/acme/repo/pull/42",
	author: "reviewer-alpha",
	head: "a".repeat(40),
	branch: "reviewer-alpha/keep-work-visible",
	base: "main",
	ticket: null,
	project: null,
	isMine: false,
	isDraft: false,
	isMuted: false,
	isStopping: false,
	isLanding: false,
	landing: null,
	pending: null,
	waits: [],
	actionError: null,
	canVerifyOutcome: false,
	waitingHours: 2,
	parent: null,
	stackedOn: null,
	alsoAsked: [],
	...placed("needsYou", "needs"),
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
	canSendToWorkers: false,
	departure: null,
	whyNot: { fix: ["not yours"], review: [] },
	why: [],
	work: { fix: { owed: [], inProgress: [], handled: [], suspended: null }, review: { owed: [], inProgress: [], handled: [], suspended: null } },
	...overrides,
});

const working = { id: "fix-42", running: true, heldBy: null, checkout: "/tmp/42", startedAt: 1, lastActiveAt: 1 };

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
			const drawnPending = row({ ...original, pending: kind, headline: `Pending ${kind} · CI running`, ...placed("working", "working"), press: "stop" });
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
		expect(intents.state("review:42")).toEqual({ busy: false, failure: "GitHub said no", holding: null });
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
		const fixing = row({ isMine: true, ...placed("working", "working"), press: "stop", headline: "fixing", session: working, whyNot: { fix: [], review: ["not theirs"] } });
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

	describe("a choice on the call", () => {
		const call: Decision = {
			eyebrow: "Your call · fix held",
			question: "Push this fix?",
			reasons: ["The fixer held it because it is bigger than the ask."],
			stale: null,
			choices: [{ id: "push", label: "Push the fix", consequence: "The fixer pushes its commits.", act: { verb: VERB.push(42), doing: "Pushing the fix" } }],
			conversation: "fix-42",
			section: "held-why",
		};
		const held = row({ isMine: true, ...placed("needsYou", "needs"), press: "push", headline: "Fix ready · held: touches auth", held: { side: "fix", conversation: "fix-42", heldFor: ["bigger-than-ask"], explains: "a".repeat(40) }, decision: call });

		test("Push takes the call off at once and says it is pushing, past the receipt, until the daemon draws no call", async () => {
			const { intents, press } = pressing([held]);
			const receipt = Promise.withResolvers<object>();
			const running = press("push", { pr: 42 }, () => receipt.promise);
			expect(intents.project([held])[0]).toMatchObject({ plate: "working", decision: null, held: null, press: null, headline: "Pushing the fix" });
			receipt.resolve({});
			await running;
			intents.observe([held]);
			expect(intents.project([held])[0]).toMatchObject({ decision: null, headline: "Pushing the fix" });
			const pushing = row({ ...held, ...placed("working", "working"), press: null, headline: "Pushing · the fixer was told", held: null, decision: null });
			intents.observe([pushing]);
			expect(intents.project([pushing])[0]).toEqual(pushing);
		});

		test("a refused Push brings the call back and says why", async () => {
			const { intents, press } = pressing([held]);
			expect(await press("push", { pr: 42 }, () => Promise.reject(new Error("PR #42 has no fix held for your Push.")))).toEqual({ kind: "refused", reason: "PR #42 has no fix held for your Push." });
			expect(intents.project([held])[0]).toEqual(held);
			expect(intents.state("push:42").failure).toBe("PR #42 has no fix held for your Push.");
		});

		test("the fixer holding again puts its new call on the row", async () => {
			const { intents, press } = pressing([held]);
			await press("push", { pr: 42 }, async () => ({}));
			const heldAgain = row({ ...held, headline: "Fix ready · held: the hook refused", decision: { ...call, reasons: ["The fixer held it because it is bigger than the ask.", "In its words: the hook refused"] } });
			intents.observe([heldAgain]);
			expect(intents.project([heldAgain])[0]).toEqual(heldAgain);
		});

		test("an answer in his own words takes the question off at once", () => {
			const question = { text: "Keep both columns?", options: [] };
			const asking = row({ isMine: true, press: "answer", question, decision: { ...call, eyebrow: "Your call · the worker asks", question: question.text, reasons: [], choices: [], section: "held-ask" } });
			const { intents, press } = pressing([asking]);
			void press("answer", { pr: 42, text: "keep both" }, () => new Promise(() => {}));
			expect(intents.project([asking])[0]).toMatchObject({ decision: null, question: null, plate: "working", headline: "Answering “keep both”" });
		});
	});
});
