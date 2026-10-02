// held.tsx — the desk of work that needs Brian's call: the asking conversation's board beside a rail — the question in plain words with what answering it needs, the choices on one click (a hard-to-reverse one counts down with Undo before it runs), the worker's reason — and the conversation under it. Imports briefs, facts, view, verbs, undo, lib/landing-judgment.

import { useState, type ReactNode } from "react";
import { Chip, controlKey, type Controls, type DeskProps, EmptyState, OptionCard, Press, StateWord } from "tend/kit";

import { PR_BOARD } from "./briefs";
import { short } from "./facts";
import { HELD_FOR, type HeldFor } from "./lib/landing-judgment";
import type { Review } from "./memory";
import { useUndoable } from "./undo";
import { runWithWords } from "./verbs";
import type { Held, Row } from "./view";

export const VERDICT_TONE = { APPROVE: "green", REQUEST_CHANGES: "red" } as const;
export const VERDICT_WORD = { APPROVE: "approve", REQUEST_CHANGES: "request changes" } as const;

/** What a choice does once its countdown ends; none for the choice that leaves things as they are. */
type Act = { readonly action: string; readonly input: object; readonly doing: string };
export type Choice = { readonly id: string; readonly label: string; readonly consequence: string; readonly act: Act | null };

/** The call on the desk: whether it only waits, the eyebrow, the question, what answering it needs, the head the explanation is behind where it moved, the choices, and the conversation whose board explains it. */
export type Decision = {
	readonly isOnlyWaiting: boolean;
	readonly eyebrow: string;
	readonly question: string;
	readonly context: readonly string[];
	readonly stale: string | null;
	readonly choices: readonly Choice[];
	readonly conversation: string | null;
};

const listed = (words: readonly string[]): string => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/** `The reviewer held it because CI has not finished at this head.` then `In its words: 19 checks still running at filing` — the criteria said once, the worker's own fact on its own line. */
const heldLines = (who: string, held: Held): string[] => {
	const reasons = listed(held.heldFor.map((criterion: HeldFor) => HELD_FOR[criterion]));
	const criteria = reasons === "" ? `${who} held it.` : `${who} held it because ${reasons}.`;
	return held.why === "" ? [criteria] : [criteria, `In its words: ${held.why}`];
};

const workerOf = (row: Row, held: Held): string => {
	if (held.side === "fix") return "The fixer";
	return row.isReviewPublic ? "The reviewer" : "The self-reviewer";
};

const staleOf =(row: Row, held: Held): string | null => (held.explains === row.head ? null : `Explains ${short(held.explains)}, head is now ${short(row.head)}`);

const LEAVE_IT: Readonly<Record<Held["side"], Choice>> = {
	review: { id: "wait", label: "Leave it held", consequence: "Nothing is posted; it stays here until you choose.", act: null },
	fix: { id: "wait", label: "Leave it held", consequence: "Nothing is pushed; it stays here until you choose.", act: null },
};

const reviewChoices = (row: Row, draft: Review, isOnlyWaiting: boolean): Choice[] => {
	const now = isOnlyWaiting ? " now" : "";
	const send: Choice = row.isReviewPublic
		? { id: "post", label: `Post the review${now}`, consequence: `Posts ${VERDICT_WORD[draft.verdict]} at ${short(draft.head)} on GitHub, as drafted.`, act: { action: "post", input: { pr: row.number }, doing: "Posting the review" } }
		: { id: "send-review", label: `Send to the worker${now}`, consequence: "The findings go to the author's worker; nothing reaches GitHub.", act: { action: "send-review", input: { pr: row.number }, doing: "Sending to the worker" } };
	const discard: Choice = { id: "discard", label: "Discard the draft", consequence: "Nothing is posted; the draft is gone.", act: { action: "discard", input: { pr: row.number }, doing: "Discarding the draft" } };
	return [...(isOnlyWaiting ? [LEAVE_IT.review] : []), send, discard];
};

const fixChoices = (row: Row, isOnlyWaiting: boolean): Choice[] => [
	...(isOnlyWaiting ? [LEAVE_IT.fix] : []),
	{ id: "push", label: isOnlyWaiting ? "Push the fix now" : "Push the fix", consequence: `The fixer pushes its commits to ${row.branch}.`, act: { action: "push", input: { pr: row.number }, doing: "Pushing the fix" } },
];

const QUESTION_OF: Readonly<Record<Held["side"], (row: Row, isOnlyWaiting: boolean) => string>> = {
	review: (row, isOnlyWaiting) => {
		if (isOnlyWaiting) return "Leave the review held, or post it now?";
		return row.isReviewPublic ? "Post this review, or discard it?" : "Send this review to the worker, or discard it?";
	},
	fix: (_row, isOnlyWaiting) => (isOnlyWaiting ? "Leave the fix held, or push it now?" : "Push this fix?"),
};

const WAITING = "Nothing needed · you can step in";

/** The call a row puts on the desk: the worker's question, else the work it held; none where nothing waits on Brian. */
export const decisionOf = (row: Row): Decision | null => {
	if (row.question !== null) {
		return {
			isOnlyWaiting: false,
			eyebrow: "Your call · the worker asks",
			question: row.question,
			context: [],
			stale: null,
			choices: row.options.map((option, index) => ({ id: `option-${index}`, label: option.label, consequence: option.consequence, act: { action: "answer", input: { pr: row.number, text: option.label }, doing: `Answering “${option.label}”` } })),
			conversation: row.session?.id ?? null,
		};
	}
	const held = row.held;
	if (held === null) return null;
	const draft = row.draft;
	return {
		isOnlyWaiting: held.isOnlyWaiting,
		eyebrow: held.isOnlyWaiting ? WAITING : `Your call · ${held.side} held`,
		question: QUESTION_OF[held.side](row, held.isOnlyWaiting),
		context: heldLines(workerOf(row, held), held),
		stale: staleOf(row, held),
		choices: held.side === "review" && draft !== null ? reviewChoices(row, draft, held.isOnlyWaiting) : fixChoices(row, held.isOnlyWaiting),
		conversation: held.conversation,
	};
};

const LETTERS = ["A", "B", "C", "D"] as const;
const keyOf = (row: Row, choice: Choice): string => controlKey(`held-${choice.id}`, String(row.number));

/** The verdict, the head, the body and the findings of a review — what Post would say. */
export function ReviewBody({ draft, title }: { readonly draft: Review; readonly title: string }) {
	return (
		<>
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">{title}</span>
				<Chip tone={VERDICT_TONE[draft.verdict]} mono={false}>{VERDICT_WORD[draft.verdict]}</Chip>
				<span className="font-mono text-fact text-muted">at {draft.head.slice(0, 7)}</span>
			</div>
			<p className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{draft.summary}</p>
			{draft.findings.length === 0 ? null : (
				<ol aria-label="Findings" className="m-0 grid list-none p-0">
					{draft.findings.map((finding, index) => (
						<li key={index} data-finding={index} className="grid grid-cols-[16px_minmax(0,1fr)] items-baseline gap-2 border-t border-line py-2">
							<span className="font-mono text-fact text-faint">{index + 1}</span>
							<span className="min-w-0 whitespace-pre-wrap text-prose text-ink">{finding}</span>
						</li>
					))}
				</ol>
			)}
		</>
	);
}

/** The words that answer a question no choice fits, and resume the worker. */
function AnswerField({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const [answer, setAnswer] = useState("");
	const key = `answer:${row.number}`;
	const state = controls.state(key);
	return (
		<div className="grid gap-2">
			<textarea
				aria-label={`Answer for PR ${row.number}`}
				placeholder={row.options.length === 0 ? "Write your answer…" : "Or answer in your own words…"}
				className="min-h-[72px] rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose text-ink"
				value={answer}
				onInput={(event) => setAnswer((event.target as HTMLTextAreaElement).value)}
			/>
			{state.failure === undefined ? null : <div role="alert" className="text-note text-red">{state.failure}</div>}
			<div>
				<Press kind="primary" size="comfortable" icon="chevron_d" busy={state.busy === true} disabled={answer.trim() === ""} onClick={() => runWithWords(controls, key, "answer", { pr: row.number, text: answer.trim() }, () => setAnswer(""))}>
					{state.busy === true ? "Sending…" : "Answer and resume"}
				</Press>
			</div>
		</div>
	);
}

/** The rail: the eyebrow, the question, what answering needs, the choices — one click each, the hard-to-reverse ones counted down with Undo — then what Post would say, or the field for an answer in words. */
function DecisionRail({ row, decision, controls }: { readonly row: Row; readonly decision: Decision; readonly controls: Controls }) {
	const { counting, start, undo } = useUndoable();
	const choose = (choice: Choice) => {
		const act = choice.act;
		if (act === null) {
			undo();
			return;
		}
		start(choice.id, () => controls.run(keyOf(row, choice), act.action, act.input));
	};
	const chosen = counting?.id ?? (decision.isOnlyWaiting ? LEAVE_IT.review.id : null);
	const doing = decision.choices.find((choice) => choice.id === counting?.id)?.act?.doing;
	const isQuestion = row.question !== null;
	return (
		<section data-decision={row.number} {...(isQuestion ? { "data-question": row.number } : {})} aria-label="Your call" className="grid gap-[10px] px-[18px] pb-4 pt-4">
			<StateWord state={decision.isOnlyWaiting ? "resting" : "needs"}>{decision.eyebrow}</StateWord>
			<h2 data-decision-question className="m-0 whitespace-pre-wrap text-pane-title font-semibold leading-[1.35] text-ink">{decision.question}</h2>
			{decision.context.map((line) => <p key={line} data-why className="m-0 text-prose leading-[1.5] text-muted">{line}</p>)}
			{decision.stale === null ? null : <p role="status" data-stale className="m-0 text-note font-medium text-amber">{decision.stale}</p>}
			{decision.choices.length === 0 ? null : (
				<div role="radiogroup" aria-label="Choices">
					{decision.choices.map((choice, index) => (
						<OptionCard key={choice.id} letter={LETTERS[index] ?? ""} title={choice.label} body={choice.consequence} chosen={chosen === choice.id} faded={counting !== null && counting.id !== choice.id} onAnswer={() => choose(choice)} />
					))}
				</div>
			)}
			{counting === null || doing === undefined ? null : (
				<div data-undo role="status" className="flex items-center gap-3 rounded-card bg-hover px-3 py-2 text-ui text-ink">
					<span className="flex-1">{doing} in {counting.left}s</span>
					<Press kind="quiet" size="comfortable" icon="x" onClick={undo}>Undo</Press>
				</div>
			)}
			{decision.choices.map((choice) => {
				const failure = controls.state(keyOf(row, choice)).failure;
				return failure === undefined ? null : <div role="alert" key={choice.id} className="text-note text-red">{failure}</div>;
			})}
			{isQuestion ? <AnswerField row={row} controls={controls} /> : null}
			{!isQuestion && row.draft !== null ? (
				<div data-draft={row.number} className="mt-2 grid gap-2 border-t border-line pt-3">
					<ReviewBody draft={row.draft} title={row.isReviewPublic ? "What Post would say" : "What the author would read"} />
				</div>
			) : null}
		</section>
	);
}

/** The board column: the asking conversation's `pr` board, or what stands in its place. */
function BoardColumn({ conversation, Boards }: { readonly conversation: string | null; readonly Boards: DeskProps["Boards"] }) {
	if (Boards === undefined) return <EmptyState icon="shapes">The board cannot open here</EmptyState>;
	if (conversation === null) return <EmptyState icon="shapes">The worker's conversation is gone, and its board with it</EmptyState>;
	return <Boards address={{ session: conversation }} boardId={PR_BOARD} />;
}

/** The held desk: the board beside the rail, what stands below the call (the gates of a held fix on his own PR), the conversation under the rail. `conversation` is the asking session where it is on the board. */
export function HeldDesk({ row, decision, controls, conversation, Conversation, Boards, header, below }: {
	readonly row: Row;
	readonly decision: Decision;
	readonly controls: Controls;
	readonly conversation: string | null;
	readonly Conversation: DeskProps["Conversation"];
	readonly Boards: DeskProps["Boards"];
	readonly header: ReactNode;
	readonly below: ReactNode;
}) {
	return (
		<div data-held-desk={row.number} className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_380px] max-[900px]:grid-cols-1">
			<div data-held-board={conversation ?? ""} className="flex min-h-0 min-w-0 flex-col">
				<BoardColumn conversation={conversation} Boards={Boards} />
			</div>
			<aside aria-label="Decision and conversation" className="flex min-h-0 flex-col border-l border-line bg-surface max-[900px]:order-first max-[900px]:border-l-0">
				<div className="max-h-[60%] flex-none overflow-y-auto">
					<div className="px-[18px] pt-4">{header}</div>
					<DecisionRail key={`${row.number}:${decision.question}`} row={row} decision={decision} controls={controls} />
					{below === null ? null : <div data-held-below className="px-[18px] pb-4">{below}</div>}
				</div>
				{conversation === null ? null : (
					<div className="flex min-h-0 flex-1 flex-col border-t border-line">
						<Conversation key={conversation} sessionId={conversation} />
					</div>
				)}
			</aside>
		</div>
	);
}
