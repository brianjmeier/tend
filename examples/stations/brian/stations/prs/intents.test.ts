import { describe, expect, test } from "bun:test";

import { createIntents } from "tend/kit";

import { asDrawn, controlOf, projectionOf, rowKey } from "./intents";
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
	const press = (action: string, input: object, answer: () => Promise<object>) => intents.run(controlOf(action, (input as { pr: number }).pr), action, input, projectionOf(rows)(action, input), answer);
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

	describe("Merge and the Auto merge switch", () => {
		const land = (tone: "ok" | "warn" | "none", fact: string) => [{ id: "land" as const, tone, facts: [fact] }];
		const ready = row({ isMine: true, ...placed("yours", "needs"), press: "autoMerge", headline: "ready — turn auto merge on", headlineTone: "ok", headlineGate: "land", gates: land("warn", "ready") });
		const armed = row({ ...ready, ...placed("yours", "working"), press: null, headline: "auto merge on", gates: land("ok", "auto merge on") });

		test("Merge says auto merge on at once, past the receipt, until GitHub's row says so", async () => {
			const { intents, press } = pressing([ready]);
			const receipt = Promise.withResolvers<object>();
			const running = press("auto-merge", { pr: 42, on: true }, () => receipt.promise);
			expect(intents.project([ready])[0]).toMatchObject({ press: null, headline: "auto merge on", gates: land("ok", "auto merge on") });
			receipt.resolve({});
			await running;
			intents.observe([ready]);
			expect(intents.project([ready])[0]).toMatchObject({ press: null, headline: "auto merge on" });
			expect(intents.state("auto-merge:42").busy).toBe(true);
			intents.observe([armed]);
			expect(intents.project([armed])[0]).toEqual(armed);
			expect(intents.state("auto-merge:42").busy).toBe(false);
		});

		test("a refused Merge puts Merge back and says why", async () => {
			const { intents, press } = pressing([ready]);
			expect(await press("auto-merge", { pr: 42, on: true }, () => Promise.reject(new Error("Pull request is in clean status")))).toEqual({ kind: "refused", reason: "Pull request is in clean status" });
			expect(intents.project([ready])[0]).toEqual(ready);
			expect(intents.state("auto-merge:42").failure).toBe("Pull request is in clean status");
		});

		test("on then off, both taken before a redraw: the row ends off, nothing left saying on", async () => {
			const { intents, press } = pressing([ready]);
			await press("auto-merge", { pr: 42, on: true }, async () => ({}));
			await press("auto-merge", { pr: 42, on: false }, async () => ({}));
			const off = row({ ...ready, gates: land("none", "auto merge off") });
			intents.observe([off]);
			expect(intents.project([off])[0]).toEqual(off);
			expect(intents.state(controlOf("auto-merge", 42)).busy).toBe(false);
		});

		test("switching it off says off at once; once GitHub took it, the merge queue's own word stands", async () => {
			const { intents, press } = pressing([armed]);
			const receipt = Promise.withResolvers<object>();
			const running = press("auto-merge", { pr: 42, on: false }, () => receipt.promise);
			expect(intents.project([armed])[0]!.gates).toEqual(land("none", "auto merge off"));
			const queued = row({ ...armed, gates: land("ok", "in the merge queue") });
			intents.observe([queued]);
			expect(intents.project([queued])[0]!.gates).toEqual(land("none", "auto merge off"));
			receipt.resolve({});
			await running;
			intents.observe([queued]);
			expect(intents.project([queued])[0]).toEqual(queued);
		});
	});

	describe("the review on the desk", () => {
		const review = { kind: "reviewed" as const, head: "a".repeat(40), summary: "Two findings", verdict: "REQUEST_CHANGES" as const, findings: [], land: false, heldFor: [], why: "two findings" };
		const toPost = row({ ...placed("needsYou", "needs"), press: "post", headline: "Review ready · Changes requested", draft: review, reviewOnDesk: review });
		const kept = row({ isMine: true, ...placed("landed", "resting"), press: null, headline: "Ready · Approved", reviewOnDesk: review, isReviewPublic: false });

		test("Post takes the draft off the desk at once and says it is posting, past the receipt, until the drawn row has no draft on the desk", async () => {
			const { intents, press } = pressing([toPost]);
			const receipt = Promise.withResolvers<object>();
			const running = press("post", { pr: 42 }, () => receipt.promise);
			expect(intents.project([toPost])[0]).toMatchObject({ plate: "working", reviewOnDesk: null, press: null, headline: "Posting the review" });
			receipt.resolve({});
			await running;
			intents.observe([toPost]);
			expect(intents.project([toPost])[0]).toMatchObject({ reviewOnDesk: null, headline: "Posting the review" });
			const reviewed = row({ ...placed("landed", "resting"), press: null, headline: "Reviewed · Changes requested" });
			intents.observe([reviewed]);
			expect(intents.project([reviewed])[0]).toEqual(reviewed);
		});

		test("a refused Post brings the draft back and says why", async () => {
			const { intents, press } = pressing([toPost]);
			await press("post", { pr: 42 }, () => Promise.reject(new Error("#42 has no draft to post")));
			expect(intents.project([toPost])[0]).toEqual(toPost);
			expect(intents.state("post:42").failure).toBe("#42 has no draft to post");
		});

		test("Discard takes the draft off at once where it stands; Send to worker says it is sending", () => {
			const discarding = pressing([kept]);
			void discarding.press("discard", { pr: 42 }, () => new Promise(() => {}));
			expect(discarding.intents.project([kept])[0]).toMatchObject({ plate: "landed", reviewOnDesk: null, headline: "Discarding the draft" });
			const sending = pressing([kept]);
			void sending.press("send-review", { pr: 42 }, () => new Promise(() => {}));
			expect(sending.intents.project([kept])[0]).toMatchObject({ plate: "working", reviewOnDesk: null, headline: "Sending to the worker" });
		});

		test("a kept review sent to the worker stays the record: the receipt lets the press go", async () => {
			const { intents, press } = pressing([kept]);
			await press("send-review", { pr: 42 }, async () => ({}));
			intents.observe([kept]);
			expect(intents.project([kept])[0]).toEqual(kept);
			expect(intents.state("send-review:42").busy).toBe(false);
		});
	});

	describe("the presses that file the row elsewhere", () => {
		test("Mute files the row as muted at once, with Unmute as its press, until the drawn row is muted", async () => {
			const original = row();
			const { intents, press } = pressing([original]);
			await press("mute", { pr: 42 }, async () => ({}));
			intents.observe([original]);
			expect(intents.project([original])[0]).toMatchObject({ plate: "muted", isMuted: true, press: "unmute", headline: "muted" });
			const muted = row({ ...placed("muted", "resting"), isMuted: true, press: "unmute", headline: "muted", headlineTone: "none" });
			intents.observe([muted]);
			expect(intents.state("mute:42").busy).toBe(false);
		});

		test("Unmute says unmuting at once, until the drawn row is not muted", async () => {
			const muted = row({ ...placed("muted", "resting"), isMuted: true, press: "unmute", headline: "muted", headlineTone: "none" });
			const { intents, press } = pressing([muted]);
			await press("unmute", { pr: 42 }, async () => ({}));
			intents.observe([muted]);
			expect(intents.project([muted])[0]).toMatchObject({ isMuted: false, press: null, headline: "unmuting" });
			const back = row();
			intents.observe([back]);
			expect(intents.project([back])[0]).toEqual(back);
		});

		test("Mute then Unmute, both taken before a redraw: the row stays where it is, not filed as muted", async () => {
			const original = row();
			const { intents, press } = pressing([original]);
			await press("mute", { pr: 42 }, async () => ({}));
			await press("unmute", { pr: 42 }, async () => ({}));
			intents.observe([original]);
			expect(intents.project([original])[0]).toEqual(original);
			expect(intents.state(controlOf("mute", 42)).busy).toBe(false);
		});

		test("Send to Workers for a new fixer keeps it on its way past an older fixer's departure", async () => {
			const fixing = row({ isMine: true, ...placed("working", "working"), press: "stop", headline: "fixing", session: working, canSendToWorkers: true, departure: { sessionId: "fix-41", by: "person", reason: null, left: true } });
			const { intents, press } = pressing([fixing]);
			await press("to-workers", { pr: 42 }, async () => ({}));
			intents.observe([fixing]);
			expect(intents.project([fixing])[0]).toMatchObject({ canSendToWorkers: false, departure: { sessionId: "fix-42", left: false } });
			expect(intents.state(controlOf("to-workers", 42)).busy).toBe(true);
		});

		test("Send to Workers shows the fixer on its way at once, until the drawn row carries the departure", async () => {
			const fixing = row({ isMine: true, ...placed("working", "working"), press: "stop", headline: "fixing", session: working, canSendToWorkers: true });
			const { intents, press } = pressing([fixing]);
			await press("to-workers", { pr: 42 }, async () => ({}));
			intents.observe([fixing]);
			expect(intents.project([fixing])[0]).toMatchObject({ canSendToWorkers: false, departure: { sessionId: "fix-42", by: "person", reason: null, left: false } });
			const departing = row({ ...fixing, canSendToWorkers: false, departure: { sessionId: "fix-42", by: "person", reason: null, left: false } });
			intents.observe([departing]);
			expect(intents.state("to-workers:42").busy).toBe(false);
		});

		test("Close says closing at once and holds it past the receipt, until the PR leaves the board", async () => {
			const original = row({ isMine: true, ...placed("yours", "resting"), press: null, headline: "waiting for approval" });
			const { intents, press } = pressing([original]);
			await press("close", { pr: 42, confirmed: true }, async () => ({}));
			intents.observe([original]);
			expect(intents.project([original])[0]).toMatchObject({ press: null, headline: "closing" });
			intents.observe([]);
			expect(intents.state("close:42").busy).toBe(false);
		});

		test("Rebase says it is rebasing onto its base at once, until the daemon takes it", async () => {
			const original = row({ isMine: true, ...placed("yours", "resting"), press: null, headline: "waiting for approval" });
			const { intents, press } = pressing([original]);
			const answer = Promise.withResolvers<object>();
			const sent = press("rebase", { pr: 42 }, () => answer.promise);
			expect(intents.project([original])[0]).toMatchObject({ plate: "yours", state: "working", press: null, headline: "rebasing onto main" });
			answer.resolve({});
			await sent;
			expect(intents.state("rebase:42").busy).toBe(false);
			expect(intents.project([original])[0]).toEqual(original);
		});

		test("Squash says it is squashing at once, and a refusal puts the row back and says why", async () => {
			const original = row({ isMine: true, ...placed("yours", "resting"), press: null, headline: "waiting for approval" });
			const { intents, press } = pressing([original]);
			const answer = Promise.withResolvers<object>();
			const sent = press("squash", { pr: 42 }, () => answer.promise);
			expect(intents.project([original])[0]).toMatchObject({ state: "working", headline: "squashing to one commit" });
			answer.reject(new Error("the lease refused the push"));
			await sent;
			expect(intents.project([original])[0]).toEqual(original);
			expect(intents.state("squash:42").failure).toBe("the lease refused the push");
		});

		test("a rebased head drawn before the receipt settles it", async () => {
			const original = row({ isMine: true, ...placed("yours", "resting"), press: null, headline: "waiting for approval" });
			const { intents, press } = pressing([original]);
			void press("rebase", { pr: 42 }, () => new Promise(() => {}));
			intents.observe([{ ...original, head: "b".repeat(40) }]);
			expect(intents.project([{ ...original, head: "b".repeat(40) }])[0]).toMatchObject({ headline: "waiting for approval" });
		});

		test("Verify outcome says it is verifying at once, until the row no longer asks for it", async () => {
			const uncertain = row({ actionError: "This review may already be on GitHub. Verify outcome before trying again.", canVerifyOutcome: true });
			const { intents, press } = pressing([uncertain]);
			await press("reconcile", { pr: 42 }, async () => ({}));
			intents.observe([uncertain]);
			expect(intents.project([uncertain])[0]).toMatchObject({ headline: "verifying the outcome", canVerifyOutcome: true });
			intents.observe([row()]);
			expect(intents.state("reconcile:42").busy).toBe(false);
		});
	});

	describe("nothing hangs", () => {
		const presses: ReadonlyArray<readonly [string, object, Row]> = [
			["auto-merge", { pr: 42, on: true }, row({ isMine: true, press: "autoMerge", gates: [{ id: "land", tone: "warn", facts: ["ready"] }] })],
			["post", { pr: 42 }, row({ press: "post", reviewOnDesk: { kind: "reviewed", head: "a".repeat(40), summary: "ok", verdict: "APPROVE", findings: [], land: false, heldFor: [], why: "ok" } })],
			["mute", { pr: 42 }, row()],
			["unmute", { pr: 42 }, row({ isMuted: true, press: "unmute" })],
			["to-workers", { pr: 42 }, row({ isMine: true, session: working, canSendToWorkers: true })],
			["close", { pr: 42, confirmed: true }, row({ isMine: true })],
			["rebase", { pr: 42 }, row({ isMine: true })],
			["squash", { pr: 42 }, row({ isMine: true })],
			["reconcile", { pr: 42 }, row({ actionError: "may already be on GitHub", canVerifyOutcome: true })],
		];

		test("a press whose PR leaves the board is let go", async () => {
			for (const [action, input, asked] of presses) {
				const { intents, press } = pressing([asked]);
				await press(action, input, async () => ({}));
				intents.observe([]);
				expect([action, intents.state(controlOf(action, 42)).busy]).toEqual([action, false]);
			}
		});

		test("a refusal the station writes on the row after the receipt puts the row back with it", async () => {
			for (const [action, input, asked] of presses) {
				const { intents, press } = pressing([asked]);
				await press(action, input, async () => ({}));
				const refused = row({ ...asked, actionError: "GitHub refused it" });
				intents.observe([refused]);
				expect([action, intents.project([refused])[0]]).toEqual([action, refused]);
			}
		});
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
