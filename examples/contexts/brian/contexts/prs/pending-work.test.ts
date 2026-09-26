import { describe, expect, test } from "bun:test";

import { createPendingWork } from "./pending-work";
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
	reviewOnDesk: null,
	isReviewPublic: true,
	session: null,
	instruction: null,
	whyNot: { fix: ["not yours"], review: [] },
	...overrides,
});

const deferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
	return { promise, resolve, reject };
};

describe("optimistic PR work", () => {
	test("a Review or Fix moves to Working immediately and remains pending after the receipt", async () => {
		for (const kind of ["review", "fix"] as const) {
			const store = createPendingWork();
			const original = row({ number: kind === "review" ? 42 : 43, isMine: kind === "fix" });
			const receipt = deferred<object>();
			const running = store.run(original, kind, () => receipt.promise);

			expect(store.project([original])[0]).toMatchObject({ plate: "working", pending: kind, press: null });
			receipt.resolve({ accepted: true });
			await running;
			store.observe([original]);
			expect(store.project([original])[0]).toMatchObject({ plate: "working", pending: kind, press: null });
		}
	});

	test("a refused press leaves null, never undefined, in the row it hands back", async () => {
		const store = createPendingWork();
		const original = row({ number: 44 });
		const receipt = deferred<object>();
		const running = store.run(original, "review", () => receipt.promise);
		expect(store.project([original])[0].actionError).toBeNull();
		receipt.reject(new Error("GitHub said no"));
		await running.catch(() => {});
		const [refused] = store.project([original]);
		expect(refused.pending).toBeNull();
		expect(refused.actionError).toBe("Could not start review for #44. GitHub said no");
		expect(Object.entries(refused).filter(([, value]) => value === undefined)).toEqual([]);
	});

	test("authority replaces pending only when a worker starts or an outcome arrives", async () => {
		const original = row();
		const store = createPendingWork();
		await store.run(original, "review", async () => ({}));

		const started = row({ session: { id: "review-42", running: true, checkout: "/tmp/42", startedAt: 2, lastActiveAt: 2 } });
		store.observe([started]);
		expect(store.project([started])[0]).toBe(started);

		const next = createPendingWork();
		await next.run(original, "review", async () => ({}));
		const drafted = row({ draft: { kind: "reviewed", head: original.head, summary: "Looks good", verdict: "APPROVE", findings: [], land: false, why: "held for your eyes" } });
		next.observe([drafted]);
		expect(next.project([drafted])[0]).toBe(drafted);
	});

	test("a failed dispatch rolls the row back and exposes a retryable error", async () => {
		const original = row();
		const store = createPendingWork();
		const request = store.run(original, "review", async () => { throw new Error("daemon unavailable"); });
		await expect(request).rejects.toThrow("daemon unavailable");

		expect(store.project([original])[0]).toMatchObject({
			plate: "needsYou",
			pending: null,
			press: "review",
			actionError: "Could not start review for #42. daemon unavailable",
		});
		await expect(store.run(original, "review", async () => ({}))).resolves.toEqual({});
	});
});
