// board-widget.ts — a monitor and the board shape it renders into, run from a station's own loop: the monitor reads its source when due, and its widget is the one HTML shape it owns on a conversation's board. No agent is in the loop; the shape is read like any other. Imports tend.

import type { Tend } from "tend";

export type WidgetBoard = Pick<Tend["board"], "read" | "patch">;

/** Where a widget stands: one shape on one conversation's board. The board is started when the conversation holds none by that id. */
export type WidgetPlace = { session: string; board: string; shape: string };

/**
 * A monitor and its widget. `read` asks the source; `render` turns a reading into the card's body (scriptless HTML, inline styles only); `everyMs` says how long a reading — or a failed read, `null` — stands before the next. `stamp` is the source's revision as the station already knows it (a PR's head): a new stamp makes the widget due at once.
 */
export type Widget<R> = {
	place: WidgetPlace;
	/** The name a board this widget starts is given: "Pull request #42". A board that already stands keeps its own. */
	boardName: string;
	size: { w: number; h: number };
	/** What the card is about, said in its footer: "PR checks". */
	source: string;
	stamp: string;
	read(): Promise<R>;
	render(reading: R): string;
	everyMs(reading: R | null): number;
};

export type WidgetFailure = { place: WidgetPlace; why: string };

type Held = { stamp: string; dueAt: number; lastGoodAt: number | null; isPlaced: boolean };

/** Where a widget lands the first time: the board's top-left corner. After that it is only ever rewritten in place, so a hand that moved it keeps it where it put it. */
export const WIDGET_ORIGIN = { x: 0, y: 0 } as const;

const keyOf = ({ session, board, shape }: WidgetPlace) => `${session}\u0000${board}\u0000${shape}`;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (character) => ESCAPES[character]!);

/** A moment as a clock face, in UTC and saying so: the station's machine and the person's screen need not share a zone. */
export const clockOf = (at: number): string => {
	const when = new Date(at);
	return `${String(when.getUTCHours()).padStart(2, "0")}:${String(when.getUTCMinutes()).padStart(2, "0")} UTC`;
};

const REASON_CHARS = 160;
const reasonOf = (error: unknown): string => {
	const text = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").trim();
	return text.length > REASON_CHARS ? `${text.slice(0, REASON_CHARS - 1)}…` : text;
};

const card = (body: string, footer: string): string =>
	`<div style="box-sizing:border-box;height:100%;padding:10px 12px;display:flex;flex-direction:column;gap:6px;font:12px/1.4 system-ui,sans-serif;color:var(--tend-ink);background:var(--tend-surface)">${body}<div style="margin-top:auto;font-size:11px;opacity:.65">${footer}</div></div>`;

/** A reading as the card shows it: the body, then where it came from and when. */
export const liveCard = (source: string, body: string, at: number): string => card(body, `live · ${escapeHtml(source)} · updated ${clockOf(at)}`);

/** A read that failed: the reason and the last good moment, never the last good numbers. */
export const unavailableCard = (source: string, why: string, lastGoodAt: number | null, at: number): string => {
	const lastGood = lastGoodAt === null ? "never read" : `last good ${clockOf(lastGoodAt)}`;
	return card(
		`<div style="font-weight:600">unavailable</div><div>${escapeHtml(why)}</div><div style="opacity:.75">${lastGood}</div>`,
		`${escapeHtml(source)} · tried ${clockOf(at)}`,
	);
};

/**
 * The runner a station drives from its loop: `tick(now, widgets)` with the widgets that should stand now. A widget is read when due — its interval ran out, or its stamp moved — and drawn as one op on its own shape: `add` where the shape is absent — on a board the conversation does not hold yet, the board is started under `boardName` in the same patch — else `set` of its `html`. It never reads, moves or writes another shape. A widget the station stops naming is forgotten here; its shape stays as last drawn.
 */
export const boardWidgets = (board: WidgetBoard) => {
	const held = new Map<string, Held>();

	const standingOf = async (place: WidgetPlace): Promise<"absent-board" | "absent-shape" | "present"> => {
		const listing = await board.read({ session: place.session, since: Number.MAX_SAFE_INTEGER });
		if (!("boards" in listing) || listing.boards[place.board] === undefined) return "absent-board";
		const whole = await board.read({ session: place.session, board: place.board });
		const read = "boards" in whole ? whole.boards[place.board] : undefined;
		if (read === undefined || !("shapes" in read)) return "absent-board";
		return read.shapes.some((shape) => shape.id === place.shape) ? "present" : "absent-shape";
	};

	const draw = async (widget: Widget<unknown>, html: string, isPlaced: boolean): Promise<void> => {
		const { session, board: id, shape } = widget.place;
		const set = () => board.patch({ session, board: id, ops: [{ op: "set", id: shape, fields: { html } }] });
		if (isPlaced) {
			await set();
			return;
		}
		const standing = await standingOf(widget.place);
		if (standing === "present") {
			await set();
			return;
		}
		const add = { op: "add", shape: { id: shape, kind: "html", ...WIDGET_ORIGIN, ...widget.size, html } } as const;
		if (standing === "absent-shape") {
			await board.patch({ session, board: id, ops: [add] });
			return;
		}
		await board.patch({ session, board: id, create: true, ops: [{ op: "rename", name: widget.boardName }, add] });
	};

	const run = async (widget: Widget<unknown>, standing: Held | undefined, now: number): Promise<{ next: Held; failure: WidgetFailure | null }> => {
		let html: string;
		let interval: number;
		let lastGoodAt = standing?.lastGoodAt ?? null;
		try {
			const reading = await widget.read();
			lastGoodAt = now;
			html = liveCard(widget.source, widget.render(reading), now);
			interval = widget.everyMs(reading);
		} catch (error) {
			html = unavailableCard(widget.source, reasonOf(error), lastGoodAt, now);
			interval = widget.everyMs(null);
		}
		const next: Held = { stamp: widget.stamp, dueAt: now + interval, lastGoodAt, isPlaced: true };
		try {
			await draw(widget, html, standing?.isPlaced ?? false);
			return { next, failure: null };
		} catch (error) {
			return { next: { ...next, isPlaced: false }, failure: { place: widget.place, why: reasonOf(error) } };
		}
	};

	const tick = async (now: number, widgets: readonly Widget<unknown>[]): Promise<WidgetFailure[]> => {
		const named = new Set(widgets.map((widget) => keyOf(widget.place)));
		for (const key of held.keys()) if (!named.has(key)) held.delete(key);
		const isDue = (widget: Widget<unknown>) => {
			const standing = held.get(keyOf(widget.place));
			return standing === undefined || standing.stamp !== widget.stamp || now >= standing.dueAt;
		};
		const failures: WidgetFailure[] = [];
		for (const widget of widgets.filter(isDue)) {
			const key = keyOf(widget.place);
			const { next, failure } = await run(widget, held.get(key), now);
			held.set(key, next);
			if (failure !== null) failures.push(failure);
		}
		return failures;
	};

	return { tick };
};

export type BoardWidgets = ReturnType<typeof boardWidgets>;
