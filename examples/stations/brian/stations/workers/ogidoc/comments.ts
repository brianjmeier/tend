import type { BoardComment } from "tend";

import type { OgidocPost } from "./server";
import type { OgidocSnapshot } from "./snapshot";

export type ThreadBinding = { readonly comment: string; readonly thread: string; readonly replies: number; readonly agentSaid: number; readonly resolved: boolean };
export type CommentLedger = { readonly threads: readonly ThreadBinding[]; readonly answered: readonly string[] };

export type CommentStep =
	| { readonly kind: "open"; readonly comment: string; readonly line: number; readonly text: string }
	| { readonly kind: "post"; readonly comment: string; readonly path: OgidocPost; readonly body: Readonly<Record<string, unknown>> }
	| { readonly kind: "answer"; readonly comment: string; readonly body: string; readonly resolve: boolean };

const LINE = /^#line-(\d+)$/;
const BOX_LINE = /^#box-(\d+)-(\d+)$/;

const pinOf = (comment: BoardComment, snapshot: OgidocSnapshot): { line: number; prefix: string } => {
	const selector = comment.target.element?.selector ?? "";
	const line = LINE.exec(selector);
	if (line !== null) return { line: Math.min(Number(line[1]), Math.max(0, snapshot.lines.length - 1)), prefix: "" };
	const boxLine = BOX_LINE.exec(selector);
	const box = boxLine === null ? undefined : snapshot.boxes[Number(boxLine[1])];
	if (boxLine !== null && box !== undefined) return { line: 0, prefix: `On ${box.name} line ${Number(boxLine[2]) + 1}: ` };
	return { line: 0, prefix: "" };
};

const fromPerson = (comment: BoardComment): boolean => comment.author === "user";

/** What the person said on the board that Ogidoc has not heard yet, and what the Worker said back in Ogidoc that the board does not show. */
export const commentStepsOf = (comments: readonly BoardComment[], snapshot: OgidocSnapshot, ledger: CommentLedger): readonly CommentStep[] => {
	const bound = new Map(ledger.threads.map((binding) => [binding.comment, binding]));
	const answered = new Set(ledger.answered);
	const steps: CommentStep[] = [];
	for (const comment of comments) {
		if (!fromPerson(comment) || comment.state === "draft" || answered.has(comment.id)) continue;
		const binding = bound.get(comment.id);
		if (binding === undefined) {
			if (comment.edited !== undefined) steps.push({ kind: "answer", comment: comment.id, body: "This edit is in the plan.", resolve: true });
			else {
				const pin = pinOf(comment, snapshot);
				steps.push({ kind: "open", comment: comment.id, line: pin.line, text: `${pin.prefix}${comment.body}` });
			}
			continue;
		}
		const thread = snapshot.threads.find((candidate) => candidate.id === binding.thread);
		if (thread === undefined) continue;
		const personReplies = (comment.replies ?? []).filter((reply) => reply.author === "user");
		for (const reply of personReplies.slice(binding.replies)) steps.push({ kind: "post", comment: comment.id, path: "/api/reply", body: { thread: thread.id, text: reply.body } });
		const agentSaid = thread.messages.filter((message) => message.by === "a");
		for (const message of agentSaid.slice(binding.agentSaid)) steps.push({ kind: "answer", comment: comment.id, body: `Worker: ${message.text}`, resolve: false });
		if (comment.state === "resolved" && !binding.resolved && !thread.resolved) steps.push({ kind: "post", comment: comment.id, path: "/api/resolve", body: { thread: thread.id } });
		if (thread.resolved && comment.state !== "resolved") steps.push({ kind: "answer", comment: comment.id, body: "Resolved in Ogidoc.", resolve: true });
	}
	return steps;
};

/** The ledger once these steps ran against this snapshot; a newly opened thread is bound by `bindOpened`. */
export const ledgerAfter = (ledger: CommentLedger, comments: readonly BoardComment[], snapshot: OgidocSnapshot): CommentLedger => ({
	answered: [...new Set([...ledger.answered, ...comments.filter((comment) => comment.edited !== undefined && fromPerson(comment) && comment.state !== "draft").map((comment) => comment.id)])],
	threads: ledger.threads.map((binding) => {
		const comment = comments.find((candidate) => candidate.id === binding.comment);
		const thread = snapshot.threads.find((candidate) => candidate.id === binding.thread);
		if (comment === undefined || thread === undefined) return binding;
		return {
			...binding,
			replies: (comment.replies ?? []).filter((reply) => reply.author === "user").length,
			agentSaid: thread.messages.filter((message) => message.by === "a").length,
			resolved: binding.resolved || comment.state === "resolved" || thread.resolved,
		};
	}),
});

/** The thread Ogidoc opened for a board comment: the newest one on that line, with that text, no comment holds yet. */
export const openedThread = (snapshot: OgidocSnapshot, ledger: CommentLedger, line: number, text: string): string | null => {
	const held = new Set(ledger.threads.map((binding) => binding.thread));
	const found = [...snapshot.threads].reverse().find((thread) => !held.has(thread.id) && thread.line === line && thread.messages[0]?.text === text.trim());
	return found?.id ?? null;
};
