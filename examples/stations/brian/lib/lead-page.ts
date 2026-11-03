import type { BoardOp, Tend } from "tend";

import { backoffAfter, type Backoff } from "./backoff";
import { messageOf } from "./errors";

export type LeadPageTend = Pick<Tend, "board">;

/** Where a station keeps one page on its lead's own board. */
export type LeadPageAt = { readonly station: string; readonly board: string; readonly page: string; readonly name: string };

export type LeadPageIo = { readonly now: () => number; readonly warn: (line: string) => void };

type PagePlace = Omit<LeadPageAt, "name"> & { readonly w: number; readonly h: number };

type PageShape = { readonly id: string; readonly kind: string; readonly x?: number; readonly y?: number; readonly w?: number; readonly h?: number; readonly html?: string };

type HeldBoard = { readonly shapes: readonly { readonly id: string; readonly kind: string }[] };

type Failing = Backoff & { readonly reason: string };

export const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const heldBoardOn = async (tend: LeadPageTend, lead: string, board: string): Promise<HeldBoard | null> => {
	const answer = await tend.board.read({ session: lead });
	if (!("boards" in answer)) throw new Error("Expected the session's boards.");
	const held = Object.hasOwn(answer.boards, board) ? answer.boards[board] : undefined;
	if (held === undefined) return null;
	if (!("shapes" in held)) throw new Error("Expected a full board read, not an unchanged revision.");
	return held;
};

const drawingOf = (at: PagePlace, standing: PageShape | undefined, html: string): BoardOp => {
	const page = { id: at.page, kind: "html" as const, x: standing?.x ?? 0, y: standing?.y ?? 0, w: standing?.w ?? at.w, h: standing?.h ?? at.h, html, drawnBy: at.station };
	return standing === undefined ? { op: "add", shape: page } : { op: "replace", shape: page };
};

const opsOf = (at: PagePlace, name: string, board: HeldBoard | null, standing: PageShape | undefined, html: string): BoardOp[] => {
	if (standing?.html === html) return [];
	if (html === "") return standing === undefined ? [] : [{ op: "remove", id: at.page }];
	return board === null ? [{ op: "rename", name }, drawingOf(at, standing, html)] : [drawingOf(at, standing, html)];
};

/** A station's page on any of its leads' boards: a missing board is made and
 *  named, a pass that reads as the page already does writes nothing, an empty
 *  page leaves, and a failure logs once per lead and reason and retries on a
 *  backoff instead of on every pass. */
export const createLeadPages = (at: PagePlace, { now, warn }: LeadPageIo) => {
	const drawn = new Map<string, string>();
	const failing = new Map<string, Failing>();
	const draw = async (tend: LeadPageTend, lead: string, name: string, html: string): Promise<void> => {
		const board = await heldBoardOn(tend, lead, at.board);
		const standing = board?.shapes.find((shape) => shape.id === at.page) as PageShape | undefined;
		const ops = opsOf(at, name, board, standing, html);
		if (ops.length > 0) await tend.board.patch({ session: lead, board: at.board, ops, ...(board === null ? { create: true } : {}) });
	};
	const failed = (lead: string, error: unknown): void => {
		const standing = failing.get(lead);
		const reason = messageOf(error);
		if (standing?.reason !== reason) warn(`the page "${at.page}" on board "${at.board}" of lead ${lead} could not be drawn: ${reason}`);
		failing.set(lead, { ...backoffAfter(standing, now()), reason });
	};
	return {
		keep: async (tend: LeadPageTend, lead: string, name: string, html: string): Promise<void> => {
			if (drawn.get(lead) === html) return;
			if ((failing.get(lead)?.notBefore ?? 0) > now()) return;
			try {
				await draw(tend, lead, name, html);
				drawn.set(lead, html);
				failing.delete(lead);
			} catch (error) {
				failed(lead, error);
			}
		},
		forget: (lead: string): void => {
			drawn.delete(lead);
			failing.delete(lead);
		},
	};
};

const PAGE_WIDTH = 900;
const PAGE_HEIGHT = 360;

/** One page on the one lead's own board, which leaves the old lead once
 *  another session leads. */
export const createLeadPage = (at: LeadPageAt, io: LeadPageIo) => {
	const pages = createLeadPages({ station: at.station, board: at.board, page: at.page, w: PAGE_WIDTH, h: PAGE_HEIGHT }, io);
	let lastLead: string | null = null;
	return async (tend: LeadPageTend, lead: string | null, html: string): Promise<void> => {
		const left = lastLead !== null && lastLead !== lead ? lastLead : null;
		lastLead = lead;
		if (left !== null) {
			pages.forget(left);
			await pages.keep(tend, left, at.name, "");
			pages.forget(left);
		}
		if (lead !== null) await pages.keep(tend, lead, at.name, html);
	};
};
