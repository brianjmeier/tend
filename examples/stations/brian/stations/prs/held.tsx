// held.tsx — the desk of work that needs Brian's call, standing in the desk's own resizable row: the asking conversation's board beside one region holding a rail — the question in plain words with what answering it needs, the choices on one click (a hard-to-reverse one waits with Undo, a hairline shrinking over the wait, before it runs), the worker's reason — and the conversation under it — its sizes remembered beside that conversation as a Worker's desk remembers its own. The view decides the call; this file renders it. Imports facts, memory, view, verbs, undo, lib/desk-arrangement, lib/desk-standing.

import { useState, type ReactNode } from "react";
import { type BoardFocus, Chip, controlKey, type Controls, type DeskProps, type DeskRegion, EmptyState, OptionCard, Press, RegionRow, StateWord, type TendBoardSession, TimeLeft, useNonceRequest, useScreen } from "tend/kit";

import { FIRST_DESK, openInArrangement, type DeskArrangement, type DeskCapacity } from "./lib/desk-arrangement";
import { useDeskStanding } from "./lib/desk-standing";
import { short } from "./facts";
import { PR_BOARD, type Review } from "./memory";
import { useUndoable } from "./undo";
import { runWithWords } from "./verbs";
import { isOnlyWaiting, VERDICT_WORD, WAIT_ID, type Choice, type Decision, type Row } from "./view";

const VERDICT_TONE = { APPROVE: "green", REQUEST_CHANGES: "red" } as const;

const LETTERS = ["A", "B", "C", "D"] as const;
const keyOf = (row: Row, choice: Choice): string => controlKey(`held-${choice.id}`, String(row.number));

/** The verdict, the head, the body and the findings of a review — what Post would say. */
export function ReviewBody({ draft, title }: { readonly draft: Review; readonly title: string }) {
	return (
		<>
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">{title}</span>
				<Chip tone={VERDICT_TONE[draft.verdict]} mono={false}>{VERDICT_WORD[draft.verdict]}</Chip>
				<span className="font-mono text-fact text-muted">at {short(draft.head)}</span>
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
				placeholder={row.question === null || row.question.options.length === 0 ? "Write your answer…" : "Or answer in your own words…"}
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

/** The rail: the eyebrow, the question, what answering needs, the way to the board's section on it, the choices — one click each, the hard-to-reverse ones held with Undo while a hairline shrinks — then what Post would say, or the field for an answer in words. */
function DecisionRail({ row, decision, controls, seeOnBoard }: { readonly row: Row; readonly decision: Decision; readonly controls: Controls; readonly seeOnBoard: (() => void) | null }) {
	const { counting, start, undo } = useUndoable();
	const choose = (choice: Choice) => {
		const act = choice.act;
		if (act === null) {
			undo();
			return;
		}
		start(choice.id, () => controls.run(keyOf(row, choice), act.verb.action, act.verb.input));
	};
	const isQuestion = row.question !== null;
	const waits = !isQuestion && row.held !== null && isOnlyWaiting(row.held.heldFor);
	const chosen = counting?.id ?? (waits ? WAIT_ID : null);
	const doing = decision.choices.find((choice) => choice.id === counting?.id)?.act?.doing;
	return (
		<section data-decision={row.number} data-question={isQuestion ? row.number : undefined} aria-label="Your call" className="grid gap-[10px] px-[18px] pb-4 pt-4">
			<StateWord state={waits ? "resting" : "needs"}>{decision.eyebrow}</StateWord>
			<h2 data-decision-question className="m-0 whitespace-pre-wrap text-pane-title font-semibold leading-[1.35] text-ink">{decision.question}</h2>
			{decision.reasons.map((line) => <p key={line} data-why className="m-0 text-prose leading-[1.5] text-muted">{line}</p>)}
			{seeOnBoard === null ? null : (
				<div>
					<Press kind="quiet" size="comfortable" icon="shapes" onClick={seeOnBoard}>See it on the board</Press>
				</div>
			)}
			{decision.stale === null ? null : <p role="status" data-stale className="m-0 text-note font-medium text-amber">{decision.stale}</p>}
			{decision.choices.length === 0 ? null : (
				<div role="radiogroup" aria-label="Choices">
					{decision.choices.map((choice, index) => (
						<OptionCard key={choice.id} letter={LETTERS[index] ?? ""} title={choice.label} body={choice.consequence} chosen={chosen === choice.id} faded={counting !== null && counting.id !== choice.id} onAnswer={() => choose(choice)} />
					))}
				</div>
			)}
			{counting === null || doing === undefined ? null : (
				<div data-undo role="status" className="relative flex items-center gap-3 overflow-hidden rounded-card bg-hover px-3 py-2 text-ui text-ink">
					<span className="flex-1">{doing}</span>
					<TimeLeft stand={counting.stand} isPaused={false} label={doing} />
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

/** The board the desk can show: the lent whiteboard on the asking conversation. */
type ShownBoard = { readonly Boards: NonNullable<DeskProps["Boards"]>; readonly conversation: string };

/** The board column: the asking conversation's `pr` board, or what stands in its place. */
function BoardColumn({ board, isLent, focus }: { readonly board: ShownBoard | null; readonly isLent: boolean; readonly focus: BoardFocus | null }) {
	if (!isLent) return <EmptyState icon="shapes">The board cannot open here</EmptyState>;
	if (board === null) return <EmptyState icon="shapes">The worker's conversation is gone, and its board with it</EmptyState>;
	return <board.Boards address={{ session: board.conversation }} boardId={PR_BOARD} focus={focus} />;
}

/** The held desk's two regions on its first open: the board at the share a Worker's board opens at, beside the call. */
const HELD_FIRST: DeskArrangement = openInArrangement(FIRST_DESK, "board");
const HELD_CAPACITY: DeskCapacity = { board: true, chat: true };
const HELD_MIN = { board: 560, chat: 360 } as const;
const HELD_MIN_BLOCK = { board: 240, chat: 320 } as const;

/** The held desk: the board beside one region holding the call — the rail, what stands below it (the gates of a held fix on his own PR) and the conversation under them — sized by the desk's own divider and remembered beside the asking conversation. `conversation` is the asking session where it is on the board. */
export function HeldDesk(props: HeldDeskProps) {
	return <HeldRow key={props.conversation === null ? "" : props.conversation.id} {...props} />;
}

type HeldDeskProps = {
	readonly row: Row;
	readonly decision: Decision;
	readonly controls: Controls;
	readonly conversation: TendBoardSession | null;
	readonly Conversation: DeskProps["Conversation"];
	readonly Boards: DeskProps["Boards"];
	readonly rememberDesk: DeskProps["rememberDesk"];
	readonly header: ReactNode;
	readonly below: ReactNode;
};

const revisionOf = (session: TendBoardSession): number => (session.conversation === undefined ? 0 : session.conversation.revision);

function HeldRow({ row, decision, controls, conversation, Conversation, Boards, rememberDesk, header, below }: HeldDeskProps) {
	const [focus, askFocus] = useNonceRequest<Omit<BoardFocus, "nonce">>();
	const screen = useScreen();
	const standing = useDeskStanding({
		remembered: conversation === null ? undefined : conversation.desk,
		first: HELD_FIRST,
		revision: conversation === null ? 0 : revisionOf(conversation),
		capacity: HELD_CAPACITY,
		given: undefined,
		onArrangement: undefined,
		rememberDesk: conversation === null || rememberDesk === undefined ? undefined : (bytes) => rememberDesk(conversation.id, bytes),
		tablet: screen.kind === "tablet",
	});
	const board: ShownBoard | null = Boards !== undefined && conversation !== null ? { Boards, conversation: conversation.id } : null;
	const seeOnBoard = board === null ? null : () => askFocus({ shape: decision.section, element: null });
	const regions: readonly DeskRegion[] = [
		{
			key: "board",
			name: "Board",
			icon: "shapes",
			min: HELD_MIN.board,
			minBlock: HELD_MIN_BLOCK.board,
			node: (
				<div data-held-board={conversation === null ? "" : conversation.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
					<BoardColumn board={board} isLent={Boards !== undefined} focus={focus} />
				</div>
			),
		},
		{
			key: "chat",
			name: "Your call",
			icon: "leaf",
			min: HELD_MIN.chat,
			minBlock: HELD_MIN_BLOCK.chat,
			...(standing.chatActivity ? { dot: "unread" as const } : {}),
			node: (
				<aside aria-label="Decision and conversation" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
					<div className="max-h-[60%] flex-none overflow-y-auto">
						<div className="px-[18px] pt-4">{header}</div>
						<DecisionRail key={`${row.number}:${decision.question}`} row={row} decision={decision} controls={controls} seeOnBoard={seeOnBoard} />
						{below === null ? null : <div data-held-below className="px-[18px] pb-4">{below}</div>}
					</div>
					{conversation === null ? null : (
						<div className="flex min-h-0 flex-1 flex-col border-t border-line">
							<Conversation key={conversation.id} sessionId={conversation.id} />
						</div>
					)}
				</aside>
			),
		},
	];
	return (
		<div data-held-desk={row.number} className="flex min-h-0 min-w-0 flex-1 flex-col">
			<RegionRow label="Held desk regions" touch={screen.touch} stacked={screen.kind === "phone"} regions={regions} layout={standing.regions} onLayout={standing.arrange} />
		</div>
	);
}
