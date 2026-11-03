
import { useState } from "react";
import { Chip, controlKey, type Controls, OptionCard, Press, StateWord, TimeLeft } from "tend/kit";

import { short } from "./facts";
import type { Review } from "./memory";
import { countingOf, type Undoable, useUndoable } from "./undo";
import { runWithWords } from "./verbs";
import { isOnlyWaiting, VERDICT_WORD, WAIT_ID } from "./view-presentation";
import type { Choice, Decision, Row } from "./view";

const VERDICT_TONE = { APPROVE: "green", REQUEST_CHANGES: "red" } as const;

const LETTERS = ["A", "B", "C", "D"] as const;
const keyOf = (row: Row, choice: Choice): string => controlKey(`held-${choice.id}`, String(row.number));
const undoablesOf = (row: Row, decision: Decision | null): Undoable[] => (decision === null ? [] : decision.choices.map((choice) => ({ id: choice.id, key: keyOf(row, choice) })));

export const isCounting = (row: Row, controls: Controls): boolean => countingOf(controls, undoablesOf(row, row.decision)) !== null;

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

export function DecisionRail({ row, decision, controls, seeOnBoard }: { readonly row: Row; readonly decision: Decision; readonly controls: Controls; readonly seeOnBoard: (() => void) | null }) {
	const { counting, start, undo } = useUndoable(controls, undoablesOf(row, decision));
	const choose = (choice: Choice) => {
		const act = choice.act;
		if (act === null) {
			undo();
			return;
		}
		start(keyOf(row, choice), act.verb.action, act.verb.input);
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
