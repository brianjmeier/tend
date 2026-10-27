import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import * as kit from "tend/kit";
import { askFollowThrough, useAskFollowThrough, cx, IconButton, Press, SecretField, sendsOnEnter, useRuntime, useTimers, type ConversationAnswer, type ConversationAsk, type ConversationQuestion, type ConversationQuestionAnswer } from "tend/kit";

import { messageOf } from "./errors";
import { clip } from "./text";


export const OPTIONS_AT_MOST = 3;
export const OPTION_CHARS = 16;

const ROW_KEYS: ReadonlySet<string> = new Set(["Enter", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown"]);

const isRowKey = (event: KeyboardEvent<HTMLElement>): boolean => ROW_KEYS.has(event.key);

const keepRowKeys = (event: KeyboardEvent<HTMLElement>): void => {
	if (event.target instanceof Element && event.target.closest("[data-reply], [data-secret-field]") !== null) return;
	if (isRowKey(event)) event.stopPropagation();
};

type SignInLinkProps = { readonly address: string; readonly onOpen: (address: string) => void };
export type SignInLinkComponent = ComponentType<SignInLinkProps>;

export const signInLinkOf = (library: object): SignInLinkComponent | null => {
	const found = (library as { readonly SignInLink?: unknown }).SignInLink;
	return typeof found === "function" ? (found as SignInLinkComponent) : null;
};

const SIGN_IN_LINK = signInLinkOf(kit);

export function SignIn({ link, address, onOpen }: SignInLinkProps & { readonly link: SignInLinkComponent | null }) {
	if (link !== null) {
		const Link = link;
		return <Link address={address} onOpen={onOpen} />;
	}
	return <Press kind="quiet" size="sm" icon="external" onClick={() => onOpen(address)}>Open sign-in page</Press>;
}

type Settlement = "open" | "sending" | "answered";
type SettlementEntry = { state: Settlement; listeners: Set<() => void>; answeredAt: number | null; forgotten: boolean };
const settlements = new Map<string, SettlementEntry>();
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
	readonly epoch?: number;
	readonly dispatch: (action: string, input: object) => Promise<object>;
	readonly onOpen: () => void;
	readonly onRefusal: (message: string) => void;
	readonly full?: boolean;
}) {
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
	const held = settlement !== "open";
	const { openExternal } = useRuntime();
	const isLive = useRef(true);
	useEffect(() => {
		isLive.current = true;
		return () => {
			isLive.current = false;
		};
	}, []);
	useAskFollowThrough(sessionId, ask, openExternal);
	const answer = async (response: ConversationAnswer): Promise<boolean> => {
		if (!begin(settlementKey, timers.now())) return false;
		let accepted = false;
		try {
			await dispatch("answer", { sessionId, requestId: ask.requestId, answer: response });
			accepted = true;
			if (!isLive.current && ask.kind !== "permission") return false;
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
		if (ask.kind === "secret") {
			const address = ask.open;
			return (
				<>
					<SecretField label="Secret" busy={held} onSend={(words) => answer({ kind: "text", text: words })} />
					{address === undefined || openExternal === undefined ? null : <SignIn link={SIGN_IN_LINK} address={address} onOpen={(href) => { openExternal(href); }} />}
				</>
			);
		}
		if (ask.kind === "questions") return <GroupRow ask={ask} busy={held} onAnswer={answer} />;
		if (ask.multiple === true) return <MultiRow ask={ask} busy={held} onAnswer={answer} />;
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

type LeafDraft = { readonly value?: string; readonly values?: readonly string[]; readonly text?: string };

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
					{secretOpen === undefined || openExternal === undefined ? null : <SignIn link={SIGN_IN_LINK} address={secretOpen} onOpen={(href) => { openExternal(href); }} />}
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
