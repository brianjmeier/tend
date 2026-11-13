import { expect, test } from "bun:test";
import { createChipWearing, DRAW_LIMIT_MS, type ChipDrawing } from "./chip-wearing";

const timers = () => {
	const pending: { readonly ms: number; readonly fire: () => void }[] = [];
	return {
		wait: (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
			pending.push({ ms, fire: resolve });
			signal.addEventListener("abort", () => reject(signal.reason), { once: true });
		}),
		elapse: (ms: number) => { for (const timer of pending.splice(0).filter((each) => each.ms <= ms)) timer.fire(); },
		pending: () => pending.length,
	};
};

const settled = async () => { for (let turn = 0; turn < 50; turn += 1) await Promise.resolve(); };

const world = () => {
	const clock = timers();
	const warned: string[] = [];
	const drawn: string[] = [];
	const wearing = createChipWearing({ wait: clock.wait, warn: (line) => warned.push(line) });
	const drawing = (sessionId: string, chips: string, draw: () => Promise<unknown> = async () => { drawn.push(sessionId); }): ChipDrawing => ({ sessionId, chips, draw });
	return { clock, warned, drawn, wearing, drawing };
};

test("a draw that never answers holds the pass only for the draw limit: the other Workers are drawn, and the hung one is drawn again next pass", async () => {
	const { clock, warned, drawn, wearing, drawing } = world();
	const ids = Array.from({ length: 20 }, (_, index) => `sess-${index}`);
	const first = ids.map((id) => (id === "sess-3" ? drawing(id, "PR #1", () => new Promise<never>(() => {})) : drawing(id, "PR #1")));
	let finished = false;
	const pass = wearing.wear(first).then(() => { finished = true; });
	await settled();
	expect(finished).toBe(false);
	expect([...drawn].sort()).toEqual(ids.filter((id) => id !== "sess-3").sort());
	clock.elapse(DRAW_LIMIT_MS);
	await pass;
	expect(finished).toBe(true);
	expect(warned).toEqual([`sess-3's card was not drawn within ${DRAW_LIMIT_MS / 1_000}s; the next pass draws it again.`]);
	drawn.length = 0;
	await wearing.wear(ids.map((id) => drawing(id, "PR #1")));
	expect(drawn).toEqual(["sess-3"]);
});

test("a draw that hangs again is warned about once, not every pass", async () => {
	const { clock, warned, wearing, drawing } = world();
	const hung = () => new Promise<never>(() => {});
	for (let pass = 0; pass < 3; pass += 1) {
		const wearingNow = wearing.wear([drawing("sess-1", "PR #1", hung)]);
		await settled();
		clock.elapse(DRAW_LIMIT_MS);
		await wearingNow;
	}
	expect(warned).toHaveLength(1);
});

test("a draw that throws is drawn again next pass", async () => {
	const { drawn, wearing, drawing } = world();
	await wearing.wear([drawing("sess-1", "PR #1", async () => { throw new Error("the session is busy"); })]);
	await wearing.wear([drawing("sess-1", "PR #1")]);
	expect(drawn).toEqual(["sess-1"]);
});

test("unchanged chips are not drawn again, and changed or forgotten ones are", async () => {
	const { drawn, wearing, drawing } = world();
	await wearing.wear([drawing("sess-1", "PR #1"), drawing("sess-2", "PR #2")]);
	await wearing.wear([drawing("sess-1", "PR #1"), drawing("sess-2", "PR #2")]);
	expect(drawn).toEqual(["sess-1", "sess-2"]);
	wearing.forget("sess-1");
	await wearing.wear([drawing("sess-1", "PR #1"), drawing("sess-2", "PR #3")]);
	expect(drawn).toEqual(["sess-1", "sess-2", "sess-1", "sess-2"]);
});

test("no more than eight draws run at once", async () => {
	const { wearing, drawing } = world();
	let running = 0;
	let most = 0;
	const slow = async () => { running += 1; most = Math.max(most, running); await settled(); running -= 1; };
	await wearing.wear(Array.from({ length: 20 }, (_, index) => drawing(`sess-${index}`, "PR #1", slow)));
	expect(most).toBe(8);
});
