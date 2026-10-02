// board-widget.ts — a monitor and the board shape it renders into, run from a station's own loop: the monitor reads its source when due, and its widget is the one HTML shape it owns on a conversation's board. No agent is in the loop; the shape is read like any other. Imports tend.

import type { BoardPatchInput, BoardReadBoard, Tend } from "tend";

import { messageOf } from "./errors";
import { clip, clockOf, oneLine } from "./text";

export type WidgetBoard = Pick<Tend["board"], "patch" | "read">;

/** Where a widget stands: one shape on one conversation's board. The board is started when the conversation holds none by that id. */
export type WidgetPlace = { session: string; board: string; shape: string };

/**
 * A monitor and its widget. `read` asks the source; `render` turns a reading into the card's body (scriptless HTML, inline styles only); `everyMs` says how long a reading — or a failed read, `null` — stands before the next, `UNTIL_THE_STAMP_MOVES` for one that stands until then. `stamp` is the source's revision as the station already knows it (a PR's head and CI state): a new stamp makes the widget due at once, and an unchanged one vouches for the reading the card shows.
 */
export type Widget<R> = {
	place: WidgetPlace;
	/** The name a board this widget starts is given: "Pull request #42". A board that already stands keeps its own. */
	boardName: string;
	/** The card's size, kept as drawn while it stays the same: a new size is set on the card with its next draw. */
	size: Size;
	/** What the card is about, said in its footer: "PR checks". */
	source: string;
	stamp: string;
	read(): Promise<R>;
	render(reading: R): string;
	everyMs(reading: R | null): number;
};

export type WidgetFailure = { place: WidgetPlace; why: string };

/** A reading that stands until the widget's stamp moves. */
export const UNTIL_THE_STAMP_MOVES = Number.POSITIVE_INFINITY;

/** Where a widget lands the first time on a board with nothing it would cover: the board's top-left corner. After that it is only ever rewritten in place, so a hand that moved it keeps it where it put it — until a new size would cover another shape. */
export const WIDGET_ORIGIN = { x: 0, y: 0 } as const;

/** How far left of the drawing a card that would cover it is placed. */
export const WIDGET_GAP = 40;

/** The longest an unchanged card goes undrawn: its freshness is never older than this. */
export const FRESHNESS_MS = 5 * 60_000;

/** The longest a refused draw waits before it is tried again, when the reading itself would stand longer. */
export const REDRAW_AFTER_REFUSAL_MS = 10 * 60_000;

const WIDGETS_AT_ONCE = 4;
const REASON_CHARS = 160;

/** What a card shows apart from its moment: a reading's body, or why the read failed. */
type Face = { isLive: boolean; body: string };
type Size = { w: number; h: number };
type Point = { x: number; y: number };
type Box = Point & Size;
type Shape = Extract<BoardReadBoard, { shapes: unknown }>["shapes"][number];
type Placed = { at: Point; isMoved: boolean };
const AT_ITS_CORNER: Placed = { at: WIDGET_ORIGIN, isMoved: false };
type Drawn = { face: Face; at: number; size: Size };
type Held = { stamp: string; dueAt: number; lastGoodAt: number | null; face: Face; drawn: Drawn | null; isRefused: boolean };
type Reading = { face: Face; interval: number; lastGoodAt: number | null };

const keyOf = ({ session, board, shape }: WidgetPlace) => `${session}\u0000${board}\u0000${shape}`;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => ESCAPES[character]!);

const card = (body: string, footer: string): string =>
	`<div style="box-sizing:border-box;height:100%;padding:10px 12px;display:flex;flex-direction:column;gap:6px;font:12px/1.4 system-ui,sans-serif;color:var(--tend-ink);background:var(--tend-surface)">${body}<div style="margin-top:auto;font-size:11px;opacity:.65">${footer}</div></div>`;

/** A read that failed: the reason and the last good moment, never the last good numbers. */
const unavailableBody = (why: string, lastGoodAt: number | null): string => {
	const lastGood = lastGoodAt === null ? "never read" : `last good ${clockOf(lastGoodAt)}`;
	return `<div style="font-weight:600">unavailable</div><div>${escapeHtml(why)}</div><div style="opacity:.75">${lastGood}</div>`;
};

/** A face as the card shows it at a moment: the body, then where it came from and when. */
export const htmlOf = (source: string, { isLive, body }: Face, at: number): string =>
	card(body, isLive ? `live · ${escapeHtml(source)} · updated ${clockOf(at)}` : `${escapeHtml(source)} · tried ${clockOf(at)}`);

const TEXT_CHAR_PX = 7;
const TEXT_LINE_PX = 18;

const boxOfPoints = (points: readonly Point[]): Box[] => {
	if (points.length === 0) return [];
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return [{ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }];
};

const isPoint = (anchor: Point | string): anchor is Point => typeof anchor !== "string";

/** The room a shape takes on the board, as far as a card must stay clear of it: an arrow anchored to a shape takes only the room that shape takes. */
const boxesOf = (shape: Shape): Box[] => {
	if ("w" in shape) return [{ x: Math.min(shape.x, shape.x + shape.w), y: Math.min(shape.y, shape.y + shape.h), w: Math.abs(shape.w), h: Math.abs(shape.h) }];
	if (shape.kind === "text") {
		const lines = shape.text.split("\n");
		const h = lines.length * TEXT_LINE_PX;
		return [{ x: shape.x, y: shape.y - h / 2, w: shape.wrapWidth ?? Math.max(...lines.map((text) => text.length)) * TEXT_CHAR_PX, h }];
	}
	if (shape.kind === "path") return boxOfPoints(shape.points);
	const bends = shape.kind === "arrow" ? shape.points ?? [] : [];
	return boxOfPoints([...[shape.from, shape.to].filter(isPoint), ...bends]);
};

const isOverlapping = (one: Box, other: Box): boolean =>
	one.x < other.x + other.w && one.x + one.w > other.x && one.y < other.y + other.h && one.y + one.h > other.y;

/** Where a card of `size` stands among the other shapes' boxes: where it stands now while that covers none of them, else `WIDGET_GAP` left of the leftmost, level with the topmost — clear of every one. */
const placeOf = (standing: Point, size: Size, others: readonly Box[]): Placed => {
	const isClear = others.every((other) => !isOverlapping({ ...standing, ...size }, other));
	if (isClear) return { at: standing, isMoved: false };
	const left = Math.min(...others.map((other) => other.x));
	const top = Math.min(...others.map((other) => other.y));
	return { at: { x: left - WIDGET_GAP - size.w, y: top }, isMoved: true };
};

const isSameFace = (one: Face, other: Face): boolean => one.isLive === other.isLive && one.body === other.body;
const isSameSize = (one: Size, other: Size): boolean => one.w === other.w && one.h === other.h;

const readOnce = async (widget: Widget<unknown>, lastGoodAt: number | null, now: number): Promise<Reading> => {
	try {
		const reading = await widget.read();
		return { face: { isLive: true, body: widget.render(reading) }, interval: widget.everyMs(reading), lastGoodAt: now };
	} catch (error) {
		return { face: { isLive: false, body: unavailableBody(clip(oneLine(messageOf(error)), REASON_CHARS), lastGoodAt) }, interval: widget.everyMs(null), lastGoodAt };
	}
};

/** `work` over every item, at most `limit` running at once, answering in the items' order. */
const atMostAtOnce = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
	const results: R[] = [];
	const queue = items.map((item, index) => ({ item, index }));
	const lane = async (): Promise<void> => {
		const next = queue.shift();
		if (next === undefined) return;
		results[next.index] = await work(next.item);
		await lane();
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
	return results;
};

/**
 * The runner a station drives from its loop: `tick(now, widgets)` with the widgets that should stand now, a few at once. A widget is read when due — its interval ran out, or its stamp moved — and drawn when its card or its size changed or its freshness grew `FRESHNESS_MS` old: a `set` of its own shape's `html` (and its size, the first time this runner draws it or when the size moved), else an `add` at its corner, else the board started under `boardName` with the shape in it. When it sets the size or adds the card it first reads the board, and a card that would then cover another shape is placed beside the drawing instead (`placeOf`). It never moves or writes another shape. A refused draw waits until the widget is next due — its interval, at most `REDRAW_AFTER_REFUSAL_MS`, or its stamp moving — and is said once, when the refusals start. A widget the station stops naming is forgotten here; its shape stays as last drawn. A tick while the last is still running does nothing.
 */
export const boardWidgets = (board: WidgetBoard) => {
	const held = new Map<string, Held>();
	let running: Promise<WidgetFailure[]> | null = null;

	const firstThatLands = async (attempts: readonly BoardPatchInput[]): Promise<void> => {
		const [attempt, ...rest] = attempts;
		try {
			await board.patch(attempt!);
		} catch (error) {
			if (rest.length === 0) throw error;
			await firstThatLands(rest);
		}
	};

	const placing = async ({ place, size }: Widget<unknown>): Promise<Placed> => {
		const answer = await board.read({ session: place.session });
		const page = "boards" in answer ? answer.boards[place.board] : undefined;
		const shapes = page !== undefined && "shapes" in page ? page.shapes : [];
		const own = shapes.find((shape) => shape.id === place.shape);
		const standing = own !== undefined && own.kind === "html" ? { x: own.x, y: own.y } : WIDGET_ORIGIN;
		return placeOf(standing, size, shapes.filter((shape) => shape.id !== place.shape).flatMap(boxesOf));
	};

	const draw = (widget: Widget<unknown>, html: string, isSized: boolean, placed: Placed): Promise<void> => {
		const { session, board: id, shape } = widget.place;
		const add = { op: "add", shape: { id: shape, kind: "html", ...placed.at, ...widget.size, html } } as const;
		const move = placed.isMoved ? placed.at : {};
		const fields = isSized ? { html } : { html, ...widget.size, ...move };
		return firstThatLands([
			{ session, board: id, ops: [{ op: "set", id: shape, fields }] },
			{ session, board: id, ops: [add] },
			{ session, board: id, create: true, ops: [{ op: "rename", name: widget.boardName }, add] },
		]);
	};

	const refresh = async (widget: Widget<unknown>, now: number): Promise<WidgetFailure | null> => {
		const key = keyOf(widget.place);
		const standing = held.get(key);
		const isDue = standing === undefined || standing.stamp !== widget.stamp || now >= standing.dueAt;
		if (!isDue && standing.isRefused) return null;
		const reading: Reading = isDue
			? await readOnce(widget, standing?.lastGoodAt ?? null, now)
			: { face: standing.face, interval: standing.dueAt - now, lastGoodAt: standing.lastGoodAt };
		const drawn = standing?.drawn ?? null;
		const isSized = drawn !== null && isSameSize(drawn.size, widget.size);
		const isDrawn = isSized && isSameFace(drawn.face, reading.face) && now - drawn.at < FRESHNESS_MS;
		const next = { stamp: widget.stamp, dueAt: now + reading.interval, lastGoodAt: reading.lastGoodAt, face: reading.face };
		if (isDrawn) {
			held.set(key, { ...next, drawn, isRefused: false });
			return null;
		}
		try {
			const placed = isSized ? AT_ITS_CORNER : await placing(widget);
			await draw(widget, htmlOf(widget.source, reading.face, now), isSized, placed);
			held.set(key, { ...next, drawn: { face: reading.face, at: now, size: widget.size }, isRefused: false });
			return null;
		} catch (error) {
			held.set(key, { ...next, dueAt: now + Math.min(reading.interval, REDRAW_AFTER_REFUSAL_MS), drawn: null, isRefused: true });
			return standing?.isRefused === true ? null : { place: widget.place, why: clip(oneLine(messageOf(error)), REASON_CHARS) };
		}
	};

	const refreshAll = async (now: number, widgets: readonly Widget<unknown>[]): Promise<WidgetFailure[]> => {
		const named = new Set(widgets.map((widget) => keyOf(widget.place)));
		for (const key of held.keys()) if (!named.has(key)) held.delete(key);
		const failures = await atMostAtOnce(widgets, WIDGETS_AT_ONCE, (widget) => refresh(widget, now));
		return failures.filter((failure) => failure !== null);
	};

	const tick = (now: number, widgets: readonly Widget<unknown>[]): Promise<WidgetFailure[]> => {
		if (running !== null) return Promise.resolve([]);
		running = refreshAll(now, widgets).finally(() => {
			running = null;
		});
		return running;
	};

	return { tick };
};

export type BoardWidgets = ReturnType<typeof boardWidgets>;
