import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { askFollowThrough, cx, IconButton, Press, SecretField, sendsOnEnter, useRuntime, useTimers, type ConversationAnswer, type ConversationAsk, type ConversationQuestion, type ConversationQuestionAnswer } from "tend/kit";

import { messageOf } from "./errors";
import { clip } from "./text";

/**
 * The answer a needs-you row takes on its second line, after the ask, in
 * the ask's own shape (R10, docs/reviews/2026-09-13-ui-smells.md): a
 * select's options as quiet presses — at most three, else two and the
 * desk — a permission's verdicts the same way, in the program's own words
 * and order (Tend mints no yes or no, no ✓ or ✕: a program may list its
 * refusal first, or three verdicts), a reply field for free text. ⏎ sends; ⇧⏎ adds a line
 * and the field grows in place to four lines, then scrolls; Esc clears the
 * draft. The row's own click still opens the desk, so nothing here lets a
 * click or a key reach the row: the keys the row and the page act on stop
 * at this edge.
 *
 * The answer rides the station's `answer` action — `sessions.respond`, the
 * verb the desk's cards and composer ride — so there is one way a dialog
 * is answered. An option is answered by the exact value the glance carried;
 * the clipped label is what the line prints. A glance that carries no
 * options (an older daemon's) sends the person to the desk rather than
 * guess a verdict. The ask clears when the draw comes back with it gone,
 * never before; a refusal is handed up in the daemon's words.
 *
 * A secret (a sign-in code) takes the kit's masked field, and its address
 * opens once through the shell's door — on this device only when this
 * device answered the ask before it (the Allow that started the sign-in).
 */

/** Up to three options stand as presses; past that, two and the desk. */
export const OPTIONS_AT_MOST = 3;
/** An option's label on the line; the whole of it as the press's title. */
export const OPTION_CHARS = 16;

/** The keys the row (⏎ opens) and the page (⌫ ⌦ archive the selection,
 *  Esc clears it, ⇧↓ ⇧↑ extend it) act on: none may leave the answer.
 *  Stopped in the capture phase, as the kit's rename field stops its Esc —
 *  a bubbling keydown never reaches a React handler on a field under
 *  happy-dom, and capture is what the composer listens in too. */
const ROW_KEYS: ReadonlySet<string> = new Set(["Enter", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown"]);

const isRowKey = (event: KeyboardEvent<HTMLElement>): boolean => ROW_KEYS.has(event.key);

/** The presses' keys stop here; a field's stop in its own handler, which
 *  must still run — the capture phase reaches the outer handler first. */
const keepRowKeys = (event: KeyboardEvent<HTMLElement>): void => {
	if (event.target instanceof Element && event.target.closest("[data-reply], [data-secret-field]") !== null) return;
	if (isRowKey(event)) event.stopPropagation();
};

/** The row and chat can be mounted together. Their controls share one local
 * settlement; the daemon remains the authority for the answer. */
type Settlement = "open" | "sending" | "answered";
type SettlementEntry = { state: Settlement; listeners: Set<() => void>; answeredAt: number | null; forgotten: boolean };
const settlements = new Map<string, SettlementEntry>();
/** This is renderer memory only. The server enforces one answer; these bounds
 * keep a navigated-away tab from retaining answered UI state forever. */
const ANSWER_MEMORY_MS = 5 * 60_000;
const MAX_REMEMBERED_ANSWERS = 256;
const settlementKeyOf = (sessionId: string, epoch: number | undefined, requestId: string): string =>
	`${sessionId}\u0000${epoch === undefined ? "" : String(epoch)}\u0000${requestId}`;
const fresh = (): SettlementEntry => ({ state: "open", listeners: new Set(), answeredAt: null, forgotten: false });
const pruneDormant = (now: number): void => {
	for (const [key, held] of settlements) {
		if (held.state === "answered" && held.listeners.size === 0 && held.answeredAt !== null && now - held.answeredAt > ANSWER_MEMORY_MS) settlements.delete(key);
	}
	const dormant = [...settlements].filter(([, held]) => held.state === "answered" && held.listeners.size === 0)
		.sort((left, right) => (left[1].answeredAt ?? 0) - (right[1].answeredAt ?? 0));
	for (const [key] of dormant.slice(0, Math.max(0, dormant.length - MAX_REMEMBERED_ANSWERS))) settlements.delete(key);
};
/** A mounted Workers view has seen the authoritative draw. Its removed or
 * replaced requests can now leave the local answer memory; navigation alone
 * never calls this cleanup. */
export function useAskSettlementDraw(
	draw: { readonly asks?: readonly { readonly id: string; readonly from: { readonly kind: string; readonly id?: string }; readonly answer: unknown }[] } | null,
	sessions: readonly { readonly id: string; readonly conversation?: { readonly epoch?: number; readonly ask?: { readonly requestId: string } } }[],
): void {
	const timers = useTimers();
	useEffect(() => {
		if (draw === null) return;
		const byId = new Map(sessions.map((session) => [session.id, session]));
		const active = new Set<string>();
		for (const ask of draw.asks ?? []) {
			if (ask.answer !== null || ask.from.kind !== "session" || ask.from.id === undefined) continue;
			active.add(settlementKeyOf(ask.from.id, byId.get(ask.from.id)?.conversation?.epoch, ask.id));
		}
		for (const session of sessions) {
			const requestId = session.conversation?.ask?.requestId;
			if (requestId !== undefined) active.add(settlementKeyOf(session.id, session.conversation?.epoch, requestId));
		}
		for (const [key, held] of settlements) {
			held.forgotten = !active.has(key);
			if (held.forgotten && held.state === "answered" && held.listeners.size === 0) settlements.delete(key);
		}
		pruneDormant(timers.now());
	}, [draw, sessions, timers]);
}
const stateOf = (key: string): Settlement => settlements.get(key)?.state ?? "open";
const subscribe = (key: string, listener: () => void, now: number): (() => void) => {
	pruneDormant(now);
	const held = settlements.get(key) ?? fresh();
	settlements.set(key, held);
	held.listeners.add(listener);
	return () => {
		held.listeners.delete(listener);
		if (held.listeners.size === 0 && (held.state === "open" || held.forgotten)) settlements.delete(key);
	};
};
const begin = (key: string, now: number): boolean => {
	pruneDormant(now);
	const held = settlements.get(key) ?? fresh();
	if (held.state !== "open") return false;
	settlements.set(key, held);
	held.state = "sending";
	for (const listener of held.listeners) listener();
	return true;
};
const finish = (key: string, state: Settlement, now: number): void => {
	const held = settlements.get(key);
	if (held === undefined) return;
	held.state = state;
	held.answeredAt = state === "answered" ? now : null;
	for (const listener of held.listeners) listener();
	if (held.listeners.size === 0 && (state === "open" || held.forgotten)) settlements.delete(key);
	pruneDormant(now);
};

export function AskAnswer({
	ask,
	sessionId,
	epoch,
	dispatch,
	onOpen,
	onRefusal,
	full = false,
}: {
	readonly ask: ConversationAsk;
	readonly sessionId: string;
	/** The child incarnation, when the caller carries it — a request
	 *  replaced by a reviving child starts clean. */
	readonly epoch?: number;
	readonly dispatch: (action: string, input: object) => Promise<object>;
	/** The desk, for the answer the line cannot hold. */
	readonly onOpen: () => void;
	readonly onRefusal: (message: string) => void;
	/** The chat has room for every option; the row keeps its short line. */
	readonly full?: boolean;
}) {
	/* The row's local state belongs to one ask: session, incarnation and
	   request together. A different request remounts the body, so nothing
	   the old ask held survives it; the same request keeps its drafts,
	   which is what a refusal's retry needs. */
	const key = settlementKeyOf(sessionId, epoch, ask.requestId);
	return <AskAnswerBody key={key} settlementKey={key} ask={ask} sessionId={sessionId} dispatch={dispatch} onOpen={onOpen} onRefusal={onRefusal} full={full} />;
}

function AskAnswerBody({
	ask,
	sessionId,
	dispatch,
	onOpen,
	onRefusal,
	full,
	settlementKey,
}: {
	readonly ask: ConversationAsk;
	readonly sessionId: string;
	readonly dispatch: (action: string, input: object) => Promise<object>;
	readonly onOpen: () => void;
	readonly onRefusal: (message: string) => void;
	readonly full: boolean;
	readonly settlementKey: string;
}) {
	const timers = useTimers();
	const subscribeToSettlement = useCallback((listener: () => void) => subscribe(settlementKey, listener, timers.now()), [settlementKey, timers]);
	const settlement = useSyncExternalStore(subscribeToSettlement, () => stateOf(settlementKey));
	const busy = settlement === "sending";
	/* A successful answer stays disabled until the draw removes the ask. */
	const held = settlement !== "open";
	const { openExternal } = useRuntime();
	/* This body's life, not the request's: a dispatch that settles after the
	   body unmounts — a replaced request, a revived child — owns nothing the
	   replacement shows. */
	const isLive = useRef(true);
	useEffect(() => {
		isLive.current = true;
		return () => {
			isLive.current = false;
		};
	}, []);
	useEffect(() => {
		const href = askFollowThrough.addressToFollow(sessionId, ask);
		if (href !== undefined) openExternal?.(href);
	}, [sessionId, ask.requestId]);
	const answer = async (response: ConversationAnswer): Promise<boolean> => {
		if (!begin(settlementKey, timers.now())) return false;
		let accepted = false;
		try {
			await dispatch("answer", { sessionId, requestId: ask.requestId, answer: response });
			accepted = true;
			/* A superseded or unmounted request cannot authorize this device to
			   follow a later sign-in address. Its settled UI state still survives
			   navigation through the request-keyed store above. */
			if (!isLive.current) return false;
			askFollowThrough.noteAnswered(sessionId);
			return true;
		} catch (error) {
			if (isLive.current) onRefusal(messageOf(error));
			return false;
		} finally {
			finish(settlementKey, accepted ? "answered" : "open", timers.now());
		}
	};
	const shape = (): ReactNode => {
		if (ask.kind === "text") return <Reply busy={held} onSend={(words) => answer({ kind: "text", text: words })} />;
		if (ask.kind === "secret") return <SecretField label="Secret" busy={held} onSend={(words) => answer({ kind: "text", text: words })} />;
		if (ask.kind === "questions") return <GroupRow ask={ask} busy={held} onAnswer={answer} />;
		/* A select that takes several: independent checks, submitted once. */
		if (ask.multiple === true) return <MultiRow ask={ask} busy={held} onAnswer={answer} />;
		/* A select's options and a permission's verdicts alike: the program's
		   own, in its order. A select that also takes the person's own words
		   says so on the glance; the words are the desk's (ledger 269) — the
		   ⋯ stands for them here, as it stands for a glance with no options. */
		const options = ask.options ?? [];
		const takesWords = ask.allowFreeform === true;
		const shown = !full && options.length > OPTIONS_AT_MOST ? options.slice(0, OPTIONS_AT_MOST - 1) : options;
		return (
			<>
				{shown.map((option) => (
					<Press key={option.value} kind="quiet" size="sm" icon="check" title={option.label} busy={busy} disabled={held} onClick={() => void answer({ kind: "choice", value: option.value })}>
						{clip(option.label, OPTION_CHARS)}
					</Press>
				))}
				{shown.length < options.length || takesWords || options.length === 0 ? <IconButton name="dots" label="More options" size={13} box={24} onClick={onOpen} /> : null}
			</>
		);
	};
	return (
		<span data-ask-answer="" className={cx("flex min-w-0 items-center gap-[6px]", full && "flex-wrap")} onKeyDownCapture={keepRowKeys}>
			{shape()}
		</span>
	);
}

/** What one question holds before it is answered. */
type LeafDraft = { readonly value?: string; readonly values?: readonly string[]; readonly text?: string };

/** One question's leaf, or null while its answer is not yet whole: a text or
 *  secret takes words, a multiple select takes one or more exact values or —
 *  where it allows — the person's own words, and a single select takes its
 *  value or, where it allows, their words. The two never mix. */
const leafFor = (question: ConversationQuestion, draft: LeafDraft | undefined): ConversationQuestionAnswer | null => {
	if (draft === undefined) return null;
	if (question.kind === "text" || question.kind === "secret") return draft.text === undefined || draft.text === "" ? null : { kind: "text", text: draft.text };
	if (question.multiple === true) {
		const values = draft.values ?? [];
		if (values.length > 0) return { kind: "choices", values };
		if (question.allowFreeform === true && draft.text !== undefined && draft.text !== "") return { kind: "text", text: draft.text };
		return null;
	}
	if (draft.value !== undefined) return { kind: "choice", value: draft.value };
	if (question.allowFreeform === true && draft.text !== undefined && draft.text !== "") return { kind: "text", text: draft.text };
	return null;
};

const ROW_INPUT = "h-6 min-w-0 rounded-press border border-line-strong bg-card px-2 text-ui text-ink outline-none placeholder:text-faint";

/** A select that takes several: each option its own check, submitted once,
 *  with the person's own words standing where the ask allows them. Picking a
 *  check replaces the words; typing replaces the picks. */
function MultiRow({ ask, busy, onAnswer }: { readonly ask: ConversationAsk; readonly busy: boolean; readonly onAnswer: (answer: ConversationAnswer) => Promise<boolean> }) {
	const [picked, setPicked] = useState<readonly string[]>([]);
	const [words, setWords] = useState("");
	const name = `${useId()}-choice`;
	const options = ask.options ?? [];
	const takesWords = ask.allowFreeform === true;
	const trimmedWords = words.trim();
	const answerable = picked.length > 0 || (takesWords && trimmedWords !== "");
	return (
		<span data-multi-answer="" className="flex min-w-0 flex-wrap items-center gap-[6px]">
			{options.map((option) => (
				<label key={option.value} className="flex items-center gap-1 text-ui text-ink" title={option.label}>
					<input
						type="checkbox"
						name={name}
						value={option.value}
						checked={picked.includes(option.value)}
						disabled={busy}
						onChange={() => {
							setWords("");
							setPicked((held) => (held.includes(option.value) ? held.filter((value) => value !== option.value) : [...held, option.value]));
						}}
					/>
					{clip(option.label, OPTION_CHARS)}
				</label>
			))}
			{takesWords ? (
				<input
					type="text"
					aria-label="Your own words"
					placeholder="Your own words…"
					value={words}
					disabled={busy}
					className={ROW_INPUT}
					onInput={(event) => {
						setPicked([]);
						setWords((event.target as HTMLInputElement).value);
					}}
				/>
			) : null}
			<Press kind="quiet" size="sm" icon="check" busy={busy} disabled={busy || !answerable} onClick={() => void onAnswer(picked.length > 0 ? { kind: "choices", values: picked } : { kind: "text", text: trimmedWords })}>Send</Press>
			<IconButton name="x" label="Cancel" size={13} box={24} disabled={busy} onClick={() => void onAnswer({ kind: "cancelled" })} />
		</span>
	);
}

/** One question of a group, drawn in the row's own controls: its options as
 *  radios or checks — each instance's names its own — a text or masked line,
 *  independent of its siblings. A select that allows the person's own words
 *  keeps them exclusive with its checks: typing replaces the picks, picking
 *  replaces the words. A secret's sign-in address is a press of its own. */
function RowQuestion({ question, index, busy, draft, onChange }: { readonly question: ConversationQuestion; readonly index: number; readonly busy: boolean; readonly draft: LeafDraft | undefined; readonly onChange: (draft: LeafDraft) => void }) {
	const label = question.title ?? question.message ?? `Question ${index + 1}`;
	const name = `${useId()}-choice`;
	const { openExternal } = useRuntime();
	const secretOpen = question.open;
	return (
		<span role="group" aria-label={label} className="flex min-w-0 flex-col gap-1">
			<span className="text-ui font-medium text-ink">{label}</span>
			{question.kind === "text" ? (
				<textarea
					aria-label={label}
					rows={1}
					placeholder={question.placeholder ?? "Reply…"}
					value={draft?.text ?? ""}
					disabled={busy}
					className={cx(ROW_INPUT, "resize-none")}
					onInput={(event) => onChange({ text: (event.target as HTMLTextAreaElement).value })}
				/>
			) : null}
			{question.kind === "secret" ? (
				<>
					<input
						type="password"
						aria-label={label}
						autoComplete="off"
						placeholder="Paste…"
						value={draft?.text ?? ""}
						disabled={busy}
						className={cx(ROW_INPUT, "font-mono text-fact")}
						onInput={(event) => onChange({ text: (event.target as HTMLInputElement).value })}
					/>
					{secretOpen === undefined ? null : (
						<Press kind="quiet" size="sm" icon="external" disabled={busy} onClick={() => openExternal?.(secretOpen)}>Open sign-in page</Press>
					)}
				</>
			) : null}
			{question.kind === "select" ? (
				<span className="flex flex-wrap items-center gap-2">
					{(question.options ?? []).map((option) => {
						const multiple = question.multiple === true;
						const values = draft?.values ?? [];
						return (
							<label key={option.value} className="flex items-center gap-1 text-ui text-ink" title={option.description ?? option.label}>
								<input
									type={multiple ? "checkbox" : "radio"}
									name={name}
									value={option.value}
									disabled={busy}
									checked={multiple ? values.includes(option.value) : draft?.value === option.value}
									onChange={() => {
										if (!multiple) {
											onChange({ value: option.value });
											return;
										}
										onChange({ values: values.includes(option.value) ? values.filter((value) => value !== option.value) : [...values, option.value] });
									}}
								/>
								{clip(option.label, OPTION_CHARS)}
								{option.description === undefined ? null : <span className="text-meta text-muted">{clip(option.description, OPTION_CHARS)}</span>}
							</label>
						);
					})}
					{question.allowFreeform === true ? (
						<input
							type="text"
							aria-label={`${label} — your own words`}
							placeholder={question.placeholder ?? "Your own words…"}
							value={draft?.text ?? ""}
							disabled={busy}
							className={ROW_INPUT}
							onInput={(event) => onChange({ text: (event.target as HTMLInputElement).value })}
						/>
					) : null}
				</span>
			) : null}
		</span>
	);
}

/** A dialog that asks several questions: every one shown, each answered on
 *  its own, submitted once as the group the SDK carries. Nothing is marked
 *  answered until the daemon acknowledges; a refusal keeps the entries. */
function GroupRow({ ask, busy, onAnswer }: { readonly ask: ConversationAsk; readonly busy: boolean; readonly onAnswer: (answer: ConversationAnswer) => Promise<boolean> }) {
	const questions = ask.questions ?? [];
	const [drafts, setDrafts] = useState<Readonly<Record<string, LeafDraft>>>({});
	const leaves = questions.map((question) => leafFor(question, drafts[question.id]));
	const complete = leaves.every((leaf) => leaf !== null);
	const submit = () => {
		if (!complete) return;
		void onAnswer({ kind: "answers", answers: questions.map((question, index) => ({ questionId: question.id, answer: leaves[index]! })) });
	};
	return (
		<span data-group-answer="" className="flex min-w-0 flex-col gap-2">
			{questions.map((question, index) => (
				<RowQuestion key={question.id} question={question} index={index} busy={busy} draft={drafts[question.id]} onChange={(draft) => setDrafts((held) => ({ ...held, [question.id]: draft }))} />
			))}
			<span className="flex items-center gap-2">
				<Press kind="quiet" size="sm" icon="check" busy={busy} disabled={busy || !complete} onClick={submit}>Send</Press>
				<IconButton name="x" label="Cancel" size={13} box={24} disabled={busy} onClick={() => void onAnswer({ kind: "cancelled" })} />
			</span>
		</span>
	);
}

/** The reply field: one line at rest with a mono ⏎ at its right; once a
 *  newline is in it the hint says all three keys and the field stands
 *  taller, to four lines, then scrolls (the intake's own behaviour). */
function Reply({ busy, onSend }: { readonly busy: boolean; readonly onSend: (words: string) => Promise<boolean> }) {
	const [draft, setDraft] = useState("");
	const hasNewline = draft.includes("\n");
	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (isRowKey(event)) event.stopPropagation();
		if (event.key === "Escape") {
			event.preventDefault();
			setDraft("");
			return;
		}
		if (!sendsOnEnter(event)) return;
		event.preventDefault();
		const words = draft.trim();
		if (words === "" || busy) return;
		void onSend(words).then((sent) => {
			if (sent) setDraft("");
		});
	};
	return (
		<span
			data-reply=""
			className={cx(
				"flex min-w-0 gap-[6px] rounded-press border border-line-strong bg-card px-2 text-ui",
				hasNewline ? "w-[320px] max-w-full flex-col items-stretch py-1" : "h-6 w-[220px] max-w-full items-center",
			)}
		>
			<textarea
				aria-label="Reply"
				rows={1}
				placeholder="Reply…"
				value={draft}
				disabled={busy}
				className="block max-h-16 min-w-0 flex-1 resize-none border-0 bg-transparent p-0 font-sans text-ui leading-4 text-ink outline-none field-sizing-content placeholder:text-faint"
				onInput={(event) => setDraft((event.target as HTMLTextAreaElement).value)}
				onKeyDownCapture={onKeyDown}
			/>
			<span className={cx("shrink-0 whitespace-nowrap font-mono text-fact text-faint", hasNewline && "self-end")}>
				{hasNewline ? "⇧⏎ newline · ⏎ send · esc clears" : "⏎"}
			</span>
		</span>
	);
}
