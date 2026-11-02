import type { BoardOp, Tend } from "tend";
import { readWholeBoard } from "tend/kit";

export type LeadPageTend = Pick<Tend, "board">;

/** Where a station keeps one page on its lead's own board. */
export type LeadPageAt = { readonly station: string; readonly board: string; readonly page: string; readonly name: string };

type PageShape = { readonly id: string; readonly kind: string; readonly x?: number; readonly y?: number; readonly w?: number; readonly h?: number; readonly html?: string };

export const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const removalOf = (at: LeadPageAt, standing: PageShape | undefined): BoardOp[] => (standing === undefined ? [] : [{ op: "remove", id: at.page }]);

const drawingOf = (at: LeadPageAt, revision: number, standing: PageShape | undefined, html: string): BoardOp[] => {
	const page = { id: at.page, kind: "html" as const, x: standing?.x ?? 0, y: standing?.y ?? 0, w: standing?.w ?? 900, h: standing?.h ?? 360, html, drawnBy: at.station };
	const named: BoardOp[] = revision === 0 ? [{ op: "rename", name: at.name }] : [];
	return [...named, standing === undefined ? { op: "add", shape: page } : { op: "replace", shape: page }];
};

/** One page on the lead's own board, drawn by the station: a pass that reads
 *  as the page already does writes nothing, an empty page leaves, and the
 *  page leaves the old lead once another session leads. */
export const createLeadPage = (at: LeadPageAt) => {
	const drawn = new Map<string, string>();
	let lastLead: string | null = null;
	const keep = async (tend: LeadPageTend, lead: string, html: string): Promise<void> => {
		if (drawn.get(lead) === html) return;
		const board = await readWholeBoard(tend, { session: lead, board: at.board });
		const standing = board.shapes.find((shape) => shape.id === at.page) as PageShape | undefined;
		const ops = html === "" ? removalOf(at, standing) : drawingOf(at, board.revision, standing, html);
		if (ops.length > 0 && standing?.html !== html) await tend.board.patch({ session: lead, board: at.board, ops, ...(board.revision === 0 ? { create: true } : {}) });
		drawn.set(lead, html);
	};
	return async (tend: LeadPageTend, lead: string | null, html: string): Promise<void> => {
		const left = lastLead !== null && lastLead !== lead ? lastLead : null;
		lastLead = lead;
		if (left !== null) {
			await keep(tend, left, "");
			drawn.delete(left);
		}
		if (lead !== null) await keep(tend, lead, html);
	};
};
