import type { BoardOp } from "tend";

import { boxLineId, DRAWN_BY, leafTexts, lineId, type Page } from "./pages";
import type { OgidocSnapshot } from "./snapshot";

export type BoardPage = { readonly id: string; readonly kind: string; readonly x?: number; readonly w?: number; readonly html?: string; readonly drawnBy?: string };

export type PersonEdit = { readonly text?: string; readonly boxes?: Readonly<Record<string, string>> };

const changedLeaves = (drawn: string, now: string): ReadonlyMap<string, string> => {
	const before = leafTexts(drawn);
	return new Map([...leafTexts(now)].filter(([id, text]) => before.has(id) && before.get(id) !== text));
};

const joined = (texts: readonly string[], changed: ReadonlyMap<string, string>, idOf: (index: number) => string): string | null => {
	let touched = false;
	const next = texts.map((text, index) => {
		const after = changed.get(idOf(index));
		if (after === undefined) return text;
		touched = true;
		return after;
	});
	return touched ? next.join("\n") : null;
};

/** What the person changed by hand in the pages Ogidoc drew, as Ogidoc's own edit body; null when nothing changed. */
export const personEditOf = (shapes: readonly BoardPage[], drawn: Readonly<Record<string, string>>, snapshot: OgidocSnapshot): PersonEdit | null => {
	const changed = new Map<string, string>();
	for (const shape of shapes) {
		const before = drawn[shape.id];
		if (before === undefined || shape.html === undefined || shape.html === before) continue;
		for (const [id, text] of changedLeaves(before, shape.html)) changed.set(id, text);
	}
	if (changed.size === 0) return null;
	const text = joined(snapshot.lines.map((line) => line.text), changed, lineId);
	const boxes = Object.fromEntries(snapshot.boxes.flatMap((box, at) => {
		const body = joined(box.lines.map((line) => line.text), changed, (index) => boxLineId(at, index));
		return body === null ? [] : [[box.name, body] as const];
	}));
	if (text === null && Object.keys(boxes).length === 0) return null;
	return { ...(text === null ? {} : { text }), ...(Object.keys(boxes).length === 0 ? {} : { boxes }) };
};

export type Redraw = { readonly ops: readonly BoardOp[]; readonly drewBack: readonly string[]; readonly drawn: Readonly<Record<string, string>> };

const GAP = 40;
const heightOf = (html: string): number => 80 + 22 * (html.match(/class="(?:l|th|c)"/g)?.length ?? 2);
const isOurs = (shape: BoardPage): boolean => shape.drawnBy === DRAWN_BY && shape.id.startsWith("ogidoc-");

/** The ops that make the board show these pages: changed pages only, pages the person deleted put back. */
export const redrawOf = (shapes: readonly BoardPage[], pages: readonly Page[], drawn: Readonly<Record<string, string>>, prune: boolean): Redraw => {
	const standing = new Map(shapes.map((shape) => [shape.id, shape]));
	const wanted = new Set(pages.map((page) => page.id));
	let right = Math.max(0, ...shapes.map((shape) => (shape.x ?? 0) + (shape.w ?? 0) + GAP));
	const ops: BoardOp[] = [];
	const drewBack: string[] = [];
	for (const page of pages) {
		const shape = standing.get(page.id);
		if (shape === undefined) {
			if (drawn[page.id] !== undefined) drewBack.push(page.title);
			ops.push({ op: "add", shape: { id: page.id, kind: "html", x: right, y: 0, w: page.w, h: heightOf(page.html), html: page.html, drawnBy: DRAWN_BY } });
			right += page.w + GAP;
			continue;
		}
		if (shape.html !== page.html || shape.drawnBy !== DRAWN_BY) {
			if (drawn[page.id] !== undefined && shape.html !== drawn[page.id]) drewBack.push(page.title);
			ops.push({ op: "set", id: page.id, fields: { html: page.html, drawnBy: DRAWN_BY } });
		}
	}
	for (const shape of shapes) if (prune && isOurs(shape) && !wanted.has(shape.id)) ops.push({ op: "remove", id: shape.id });
	return { ops, drewBack, drawn: Object.fromEntries(pages.map((page) => [page.id, page.html])) };
};
