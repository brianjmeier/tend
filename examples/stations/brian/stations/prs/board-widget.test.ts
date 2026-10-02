import { describe, expect, test } from "bun:test";

import { boardWidgets, UNTIL_THE_STAMP_MOVES, WIDGET_GAP, type Widget } from "./lib/board-widget";
import { memoryBoard } from "./testing/memory-board";

const MINUTE = 60_000;
const START = Date.parse("2026-10-01T21:32:00Z");

type Count = { value: number };

/** A monitor over a counter the test turns: it reads the number, or fails with the reason the test gives. */
const counterWidget = (source: { value: number | Error }, overrides: Partial<Widget<Count>> = {}): Widget<Count> => ({
	place: { session: "sess-1", board: "pr", shape: "counter" },
	boardName: "Counter board",
	size: { w: 240, h: 120 },
	source: "the counter",
	stamp: "a",
	read: async () => {
		if (source.value instanceof Error) throw source.value;
		return { value: source.value };
	},
	render: (reading) => `<b>count ${reading.value}</b>`,
	everyMs: () => MINUTE,
	...overrides,
});

const htmlOf = (shapes: { id: string }[], id: string): string => {
	const shape = shapes.find((candidate) => candidate.id === id);
	if (shape === undefined || !("html" in shape)) throw new Error(`no html shape ${id}`);
	return shape.html as string;
};

describe("a board widget", () => {
	test("the first tick starts the board under the widget's board name and adds the widget at its corner, saying its source and freshness", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);

		expect(await widgets.tick(START, [counterWidget({ value: 3 })])).toEqual([]);

		expect(boards.patches).toEqual([{ session: "sess-1", board: "pr", create: true, ops: [{ op: "rename", name: "Counter board" }, { op: "add", shape: expect.objectContaining({ id: "counter", kind: "html", x: 0, y: 0, w: 240, h: 120 }) }] }]);
		expect(boards.nameOf("sess-1", "pr")).toBe("Counter board");
		const html = htmlOf(boards.shapesOn("sess-1", "pr"), "counter");
		expect(html).toContain("count 3");
		expect(html).toContain("live · the counter · updated 21:32 UTC");
	});

	test("on a board that already exists the widget is added at its corner, and the board's name and drawing stay untouched", async () => {
		const boards = memoryBoard();
		boards.draw("sess-1", "pr", [{ id: "note", kind: "rect", x: 400, y: 40, w: 120, h: 60, text: "mine" }]);
		const widgets = boardWidgets(boards.board);

		await widgets.tick(START, [counterWidget({ value: 3 })]);

		expect(boards.patches).toEqual([{ session: "sess-1", board: "pr", ops: [{ op: "add", shape: expect.objectContaining({ id: "counter" }) }] }]);
		expect(boards.shapesOn("sess-1", "pr")[0]).toEqual({ id: "note", kind: "rect", x: 400, y: 40, w: 120, h: 60, text: "mine" });
	});

	test("a later due tick only sets the widget's html, leaving where a hand moved it", async () => {
		const boards = memoryBoard();
		const source = { value: 3 as number | Error };
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget(source)]);
		const moved = boards.shapesOn("sess-1", "pr").map((shape) => ({ ...shape, x: 500, y: 300 }));
		boards.draw("sess-1", "pr", [{ id: "note", kind: "rect", x: 0, y: 0, w: 80, h: 40, text: "theirs" }, ...moved]);

		source.value = 5;
		await widgets.tick(START + MINUTE, [counterWidget(source)]);

		expect(boards.patches.slice(1)).toEqual([{ session: "sess-1", board: "pr", ops: [{ op: "set", id: "counter", fields: { html: expect.stringContaining("count 5") } }] }]);
		const [note, widget] = boards.shapesOn("sess-1", "pr");
		expect(note).toEqual({ id: "note", kind: "rect", x: 0, y: 0, w: 80, h: 40, text: "theirs" });
		expect(widget).toMatchObject({ x: 500, y: 300 });
		expect(htmlOf([widget!], "counter")).toContain("updated 21:33 UTC");
	});

	test("a widget whose size moves is set to its new size where it stands, and only then", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget({ value: 3 })]);
		boards.draw("sess-1", "pr", boards.shapesOn("sess-1", "pr").map((shape) => ({ ...shape, x: 500, y: 300 })));

		await widgets.tick(START + MINUTE, [counterWidget({ value: 3 }, { size: { w: 720, h: 228 } })]);
		await widgets.tick(START + 2 * MINUTE, [counterWidget({ value: 4 }, { size: { w: 720, h: 228 } })]);

		expect(boards.patches.slice(1)).toEqual([
			{ session: "sess-1", board: "pr", ops: [{ op: "set", id: "counter", fields: { html: expect.stringContaining("count 3"), w: 720, h: 228 } }] },
			{ session: "sess-1", board: "pr", ops: [{ op: "set", id: "counter", fields: { html: expect.stringContaining("count 4") } }] },
		]);
		expect(boards.shapesOn("sess-1", "pr")[0]).toMatchObject({ x: 500, y: 300, w: 720, h: 228 });
	});

	test("a card that grows over a drawing is placed left of it, level with its top, clear of every shape, and the drawing is untouched", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget({ value: 3 }, { size: { w: 260, h: 132 } })]);
		const drawing: Parameters<typeof boards.draw>[2] = [
			{ id: "scan", kind: "rect", x: 300, y: 20, w: 160, h: 60, text: "Smoke scan" },
			{ id: "findings", kind: "rect", x: 520, y: 20, w: 160, h: 60, text: "findings" },
			{ id: "caption", kind: "text", x: 300, y: 0, text: "Where it sits" },
			{ id: "flow", kind: "arrow", from: "scan", to: { x: 900, y: 400 } },
			{ id: "ink", kind: "path", points: [{ x: 320, y: 150 }, { x: 700, y: 260 }] },
		];
		boards.draw("sess-1", "pr", [...boards.shapesOn("sess-1", "pr"), ...drawing]);

		await widgets.tick(START + MINUTE, [counterWidget({ value: 3 }, { size: { w: 720, h: 228 } })]);

		const [card, ...rest] = boards.shapesOn("sess-1", "pr");
		expect(rest).toEqual(drawing);
		expect(card).toMatchObject({ id: "counter", x: 300 - WIDGET_GAP - 720, y: -9, w: 720, h: 228 });
		const box = card as { x: number; y: number; w: number; h: number };
		expect(box.x + box.w).toBeLessThan(300);
	});

	test("a card first placed at its full size beside a drawing at the corner lands left of the drawing", async () => {
		const boards = memoryBoard();
		boards.draw("sess-1", "pr", [{ id: "note", kind: "rect", x: 100, y: 40, w: 120, h: 60, text: "mine" }]);
		const widgets = boardWidgets(boards.board);

		await widgets.tick(START, [counterWidget({ value: 3 }, { size: { w: 720, h: 228 } })]);

		expect(boards.patches).toEqual([{ session: "sess-1", board: "pr", ops: [{ op: "add", shape: expect.objectContaining({ id: "counter", x: 100 - WIDGET_GAP - 720, y: 40, w: 720, h: 228 }) }] }]);
		expect(boards.shapesOn("sess-1", "pr")[0]).toEqual({ id: "note", kind: "rect", x: 100, y: 40, w: 120, h: 60, text: "mine" });
	});

	test("a card that grows on a board with nothing else on it keeps the corner", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget({ value: 3 })]);

		await widgets.tick(START + MINUTE, [counterWidget({ value: 3 }, { size: { w: 720, h: 228 } })]);

		expect(boards.shapesOn("sess-1", "pr")).toEqual([expect.objectContaining({ id: "counter", x: 0, y: 0, w: 720, h: 228 })]);
	});

	test("a card a hand moved into open space grows where it stands", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget({ value: 3 })]);
		const moved = boards.shapesOn("sess-1", "pr").map((shape) => ({ ...shape, x: 0, y: 600 }));
		boards.draw("sess-1", "pr", [{ id: "note", kind: "rect", x: 0, y: 0, w: 400, h: 300, text: "theirs" }, ...moved]);

		await widgets.tick(START + MINUTE, [counterWidget({ value: 3 }, { size: { w: 720, h: 228 } })]);

		expect(boards.patches.at(-1)).toEqual({ session: "sess-1", board: "pr", ops: [{ op: "set", id: "counter", fields: { html: expect.any(String), w: 720, h: 228 } }] });
		expect(boards.shapesOn("sess-1", "pr")[1]).toMatchObject({ x: 0, y: 600, w: 720, h: 228 });
	});

	test("a tick before the interval runs out reads nothing and draws nothing", async () => {
		const boards = memoryBoard();
		let reads = 0;
		const widget = counterWidget({ value: 3 }, { read: async () => { reads += 1; return { value: 3 }; } });
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [widget]);

		await widgets.tick(START + MINUTE / 2, [widget]);

		expect(reads).toBe(1);
		expect(boards.patches).toHaveLength(1);
	});

	test("a moved stamp makes the widget due before its interval runs out", async () => {
		const boards = memoryBoard();
		const source = { value: 3 as number | Error };
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget(source, { everyMs: () => 10 * MINUTE })]);

		source.value = 4;
		await widgets.tick(START + MINUTE / 2, [counterWidget(source, { stamp: "b", everyMs: () => 10 * MINUTE })]);

		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("count 4");
	});

	test("a failed read shows the widget unavailable with the reason and the last good time, never the old numbers", async () => {
		const boards = memoryBoard();
		const source = { value: 3 as number | Error };
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget(source)]);

		source.value = new Error("gh exited with status 1. <HTTP 502>");
		await widgets.tick(START + 2 * MINUTE, [counterWidget(source)]);

		const html = htmlOf(boards.shapesOn("sess-1", "pr"), "counter");
		expect(html).toContain("unavailable");
		expect(html).toContain("gh exited with status 1. &lt;HTTP 502&gt;");
		expect(html).toContain("last good 21:32 UTC");
		expect(html).toContain("the counter · tried 21:34 UTC");
		expect(html).not.toContain("count 3");
		expect(html).not.toContain("live");

		await widgets.tick(START + 3 * MINUTE, [counterWidget(source)]);
		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("last good 21:32 UTC");
	});

	test("a widget whose first read fails says it was never read", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);

		await widgets.tick(START, [counterWidget({ value: new Error("no token") })]);

		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("never read");
	});

	test("a widget removed by a hand comes back at its corner when it is next drawn", async () => {
		const boards = memoryBoard();
		const source = { value: 3 as number | Error };
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget(source)]);
		boards.draw("sess-1", "pr", []);

		source.value = 4;
		expect(await widgets.tick(START + MINUTE, [counterWidget(source)])).toEqual([]);

		expect(boards.shapesOn("sess-1", "pr")).toEqual([expect.objectContaining({ id: "counter", x: 0, y: 0 })]);
		expect(boards.patches.at(-1)).toEqual({ session: "sess-1", board: "pr", ops: [{ op: "add", shape: expect.objectContaining({ id: "counter" }) }] });
	});

	test("an unchanged card is not drawn again until its freshness would lie by more than five minutes", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [counterWidget({ value: 3 })]);

		await widgets.tick(START + MINUTE, [counterWidget({ value: 3 })]);
		await widgets.tick(START + 4 * MINUTE, [counterWidget({ value: 3 })]);
		expect(boards.patches).toHaveLength(1);

		await widgets.tick(START + 5 * MINUTE, [counterWidget({ value: 3 })]);
		expect(boards.patches).toHaveLength(2);
		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("updated 21:37 UTC");
	});

	test("a reading that stands until the stamp moves is not read again, but its card stays fresh", async () => {
		const boards = memoryBoard();
		let reads = 0;
		const widget = (stamp: string) => counterWidget({ value: 3 }, { stamp, everyMs: () => UNTIL_THE_STAMP_MOVES, read: async () => { reads += 1; return { value: 3 }; } });
		const widgets = boardWidgets(boards.board);
		await widgets.tick(START, [widget("a")]);

		await widgets.tick(START + 60 * MINUTE, [widget("a")]);
		expect(reads).toBe(1);
		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("updated 22:32 UTC");

		await widgets.tick(START + 61 * MINUTE, [widget("b")]);
		expect(reads).toBe(2);
	});

	test("a board that refuses the widget is tried again only when the widget is next due, and the refusal is said once", async () => {
		let attempts = 0;
		const widgets = boardWidgets({ ...memoryBoard().board, patch: async () => {
			attempts += 1;
			throw new Error("This conversation already holds 8 boards; drop one before drawing a new one.");
		} });
		const widget = counterWidget({ value: 1 }, { everyMs: () => 2 * MINUTE });

		const first = await widgets.tick(START, [widget]);
		const attemptsAtFirst = attempts;
		const meanwhile = await widgets.tick(START + MINUTE, [widget]);
		expect(attempts).toBe(attemptsAtFirst);
		const again = await widgets.tick(START + 2 * MINUTE, [widget]);

		expect(attempts).toBe(2 * attemptsAtFirst);
		expect(first.map((failure) => failure.why)).toEqual(["This conversation already holds 8 boards; drop one before drawing a new one."]);
		expect([...meanwhile, ...again]).toEqual([]);
	});

	test("one board refusing does not keep the other widgets from drawing", async () => {
		const boards = memoryBoard();
		const widgets = boardWidgets({ ...boards.board, patch: async (input) => {
			if (input.session === "sess-full") throw new Error("This conversation already holds 8 boards; drop one before drawing a new one.");
			return boards.board.patch(input);
		} });
		const full = counterWidget({ value: 1 }, { place: { session: "sess-full", board: "pr", shape: "counter" } });

		const failures = await widgets.tick(START, [full, counterWidget({ value: 2 })]);

		expect(failures.map((failure) => failure.place.session)).toEqual(["sess-full"]);
		expect(htmlOf(boards.shapesOn("sess-1", "pr"), "counter")).toContain("count 2");
	});
});
