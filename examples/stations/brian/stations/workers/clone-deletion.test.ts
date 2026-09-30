import { describe, expect, test } from "bun:test";

import { CloneDeletion } from "./clone-deletion";

const deferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
	return { promise, resolve, reject };
};

describe("confirmed clone deletion", () => {
	test("owns an in-flight batch after subscribers leave, records each outcome, and retries only failures", async () => {
		const deletion = new CloneDeletion();
		const first = deferred<object>();
		const calls: string[] = [];
		const dispatch = (_action: string, input: object) => {
			const slot = (input as { workerId: string }).workerId;
			calls.push(slot);
			return slot === "one" && calls.length === 1 ? first.promise : Promise.resolve({ deleted: slot });
		};
		const notifications: number[] = [];
		const unsubscribe = deletion.subscribe(() => notifications.push(notifications.length));
		expect(deletion.start([{ slot: "one", goal: "One" }, { slot: "two", goal: "Two" }, { slot: "one", goal: "One" }], dispatch)).toBe(true);
		expect(deletion.start([{ slot: "one", goal: "One" }], dispatch)).toBe(false);
		expect(deletion.snapshot()?.items.map(item => item.status)).toEqual(["deleting", "queued"]);
		unsubscribe();
		first.reject(new Error("remote unavailable"));
		await deletion.settled();
		expect(deletion.snapshot()?.items.map(item => [item.status, item.error])).toEqual([
			["failed", "remote unavailable"],
			["deleted", null],
		]);
		expect(calls).toEqual(["one", "two"]);
		expect(notifications.length).toBeGreaterThan(0);
		expect(deletion.retry(dispatch)).toBe(true);
		await deletion.settled();
		expect(calls).toEqual(["one", "two", "one"]);
		expect(deletion.snapshot()?.items.map(item => item.status)).toEqual(["deleted", "deleted"]);
	});
});
