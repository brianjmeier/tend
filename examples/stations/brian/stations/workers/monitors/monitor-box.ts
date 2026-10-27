import type { BoardOp, BoardReadBoard, Tend } from "tend";
import { occupiedBy } from "tend/kit";

import type { MonitorFact, MonitorFacts } from "./monitor-facts";

export const MONITOR_BOX_SHAPE = "workers-monitors";

const BOX_WIDTH = 480;
const BOX_HEIGHT = 320;
const BOX_GAP = 40;
const FRESH_BOARD = "monitors";
const FRESH_BOARD_NAME = "Monitors";
const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ESCAPES[character]!);

const clockOf = (stamp: string): string => `${stamp.slice(11, 16)} UTC`;

const isAlerting = (fact: MonitorFact): boolean => fact.status === "alert" || fact.status === "error";

const isResting = (fact: MonitorFact): boolean => fact.status === "paused" || fact.status === "disabled";

const rankOf = (fact: MonitorFact): number => {
	if (isAlerting(fact)) return 0;
	if (isResting(fact)) return 2;
	return 1;
};

const stateOf = (fact: MonitorFact): string => {
	if (fact.status === "alert") return "alerting";
	if (fact.status === "error") return `failing ${fact.failures}×`;
	if (fact.status === "paused") return "paused";
	if (fact.status === "disabled") return "off";
	return "waiting";
};

const thenWordsOf = (then: string): string => (then === "mail" ? "wake the worker" : then);

const lastCheckOf = (fact: MonitorFact): string | null => {
	const parts = [fact.summary, fact.at === null ? null : `checked ${clockOf(fact.at)}`].filter((part): part is string => part !== null);
	return parts.length === 0 ? null : parts.join(" · ");
};

const firedOf = (fact: MonitorFact): string | null =>
	fact.firedAt === null ? null : `fired ${clockOf(fact.firedAt)}, ${fact.ran === null ? "woke the worker" : `ran ${fact.ran}`}`;

const metaOf = (text: string | null): string => (text === null ? "" : `<p class="tend-meta">${escaped(text)}</p>`);

const rowHtml = (fact: MonitorFact): string => {
	const warn = isAlerting(fact) ? " is-warn" : "";
	return `<div class="tend-callout${warn}">` +
		`<p><strong>${escaped(fact.name)}</strong> <span class="tend-chip${warn}">${escaped(stateOf(fact))}</span></p>` +
		metaOf(`When: ${fact.when} · Then: ${thenWordsOf(fact.then)}`) +
		metaOf(lastCheckOf(fact)) +
		metaOf(fact.next === null ? null : `next check ${clockOf(fact.next)}`) +
		metaOf(firedOf(fact)) +
		`</div>`;
};

export const monitorBoxHtmlOf = (facts: readonly MonitorFact[]): string => {
	const ordered = facts.map((fact, index) => ({ fact, index })).sort((left, right) => rankOf(left.fact) - rankOf(right.fact) || left.index - right.index);
	const alerting = facts.filter(isAlerting).length;
	const chip = alerting === 0 ? "" : ` <span class="tend-chip is-warn">${alerting} alerting</span>`;
	return `<h1>Monitors${chip}</h1>${ordered.map(({ fact }) => rowHtml(fact)).join("")}`;
};

type Board = Extract<BoardReadBoard, { shapes: unknown }>;

type BoardShape = Board["shapes"][number];

type BoxTend = { readonly board: Pick<Tend["board"], "read" | "patch"> };

const besideOthers = (board: Board | undefined): { readonly x: number; readonly y: number } => {
	const others = board?.shapes.filter((shape) => shape.id !== MONITOR_BOX_SHAPE && shape.anchor === undefined) ?? [];
	const occupied = occupiedBy(others, board?.shapes ?? []);
	if (occupied.length === 0) return { x: 0, y: 0 };
	return { x: Math.max(...occupied.map((other) => other.x + other.w)) + BOX_GAP, y: Math.min(...occupied.map((other) => other.y)) };
};

const opsFor = (board: Board | undefined, html: string | null, drawnBy: string): BoardOp[] => {
	const standing = board?.shapes.find((shape) => shape.id === MONITOR_BOX_SHAPE);
	if (html === null) return standing === undefined ? [] : [{ op: "remove", id: MONITOR_BOX_SHAPE }];
	if (standing?.kind === "html" && standing.html === html) return [];
	if (standing?.kind === "html") return [{ op: "set", id: MONITOR_BOX_SHAPE, fields: { html } }];
	const at = standing !== undefined && "x" in standing && "y" in standing ? { x: standing.x, y: standing.y } : besideOthers(board);
	const shape = { id: MONITOR_BOX_SHAPE, kind: "html", ...at, w: BOX_WIDTH, h: BOX_HEIGHT, html, drawnBy } as BoardShape;
	return [standing === undefined ? { op: "add", shape } : { op: "replace", shape }];
};

export const createMonitorBoxes = ({ drawnBy }: { readonly drawnBy: string }) => {
	const drawn = new Map<string, string>();
	const drawOn = async (tend: BoxTend, session: string, html: string | null): Promise<void> => {
		const answer = await tend.board.read({ session });
		if (!("boards" in answer)) return;
		const boards = Object.entries(answer.boards).flatMap(([id, board]): [string, Board][] => ("shapes" in board ? [[id, board]] : []));
		const holder = boards.find(([, board]) => board.shapes.some((shape) => shape.id === MONITOR_BOX_SHAPE));
		if (html === null && holder === undefined) return;
		const [boardId, board] = holder ?? boards[0] ?? [FRESH_BOARD, undefined];
		const ops = opsFor(board, html, drawnBy);
		if (ops.length === 0) return;
		if (board === undefined) {
			await tend.board.patch({ session, board: boardId, create: true, expectedRevision: 0, ops: [{ op: "rename", name: FRESH_BOARD_NAME }, ...ops] });
			return;
		}
		await tend.board.patch({ session, board: boardId, expectedRevision: board.revision, ops });
	};
	const keep = async (tend: BoxTend, facts: MonitorFacts, sessions: readonly string[]): Promise<void> => {
		const live = new Set(sessions);
		for (const session of [...drawn.keys()]) if (!live.has(session)) drawn.delete(session);
		for (const session of sessions) {
			const held = facts[session] ?? [];
			const html = held.length === 0 ? null : monitorBoxHtmlOf(held);
			if (html === null ? !drawn.has(session) : drawn.get(session) === html) continue;
			const isDrawn = await drawOn(tend, session, html).then(() => true, () => false);
			if (!isDrawn) continue;
			if (html === null) drawn.delete(session);
			else drawn.set(session, html);
		}
	};
	return { keep };
};

export type MonitorBoxes = ReturnType<typeof createMonitorBoxes>;
