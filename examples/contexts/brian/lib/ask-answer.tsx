import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { askFollowThrough, cx, IconButton, isFreeformOption, Press, SecretField, sendsOnEnter, useRuntime, type ConversationAsk } from "tend/kit";

import { messageOf } from "./errors";
import { clip } from "./text";

/**
 * The answer a needs-you row takes on its second line, after the ask, in
 * the ask's own shape (R10, docs/reviews/2026-09-13-ui-smells.md): a
 * select's options as quiet presses — at most three, else two and the
 * desk — `✓ Allow · ✕ Deny` for a permission, a reply field for free text.
 * ⏎ sends; ⇧⏎ adds a line and the field grows in place to four lines, then
 * scrolls; Esc clears the draft. The row's own click still opens the desk,
 * so nothing here lets a click or a key reach the row: the keys the row and
 * the page act on stop at this edge.
 *
 * The answer rides the context's `answer` action — `sessions.respond`, the
 * verb the desk's cards and composer ride — so there is one way a dialog
 * is answered. The ask clears when the draw comes back with it gone, never
 * before; a refusal is handed up in the daemon's words.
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

type Answer = { readonly value: string } | { readonly confirmed: boolean };

export function AskAnswer({
	ask,
	sessionId,
	dispatch,
	onOpen,
	onRefusal,
}: {
	readonly ask: ConversationAsk;
	readonly sessionId: string;
	readonly dispatch: (action: string, input: object) => Promise<object>;
	/** The desk, for the answer the line cannot hold. */
	readonly onOpen: () => void;
	readonly onRefusal: (message: string) => void;
}) {
	const [busy, setBusy] = useState(false);
	/* An ask answered stays answered until the glance carries the next one:
	   the presses do not wake between the send and the draw that clears
	   them, so a second press cannot meet "no longer pending". */
	const [answered, setAnswered] = useState<string | null>(null);
	const held = busy || answered === ask.requestId;
	const { openExternal } = useRuntime();
	useEffect(() => {
		const href = askFollowThrough.addressToFollow(sessionId, ask);
		if (href !== undefined) openExternal?.(href);
	}, [sessionId, ask.requestId]);
	const answer = async (response: Answer): Promise<boolean> => {
		setBusy(true);
		try {
			await dispatch("answer", { sessionId, requestId: ask.requestId, ...response });
			askFollowThrough.noteAnswered(sessionId);
			setAnswered(ask.requestId);
			return true;
		} catch (error) {
			onRefusal(messageOf(error));
			return false;
		} finally {
			setBusy(false);
		}
	};
	const shape = (): ReactNode => {
		if (ask.kind === "permission") {
			return (
				<>
					<Press kind="quiet" size="sm" icon="check" busy={busy} disabled={held} onClick={() => void answer({ confirmed: true })}>Allow</Press>
					<Press kind="quiet" size="sm" icon="x" busy={busy} disabled={held} onClick={() => void answer({ confirmed: false })}>Deny</Press>
				</>
			);
		}
		if (ask.kind === "text") return <Reply busy={held} onSend={(words) => answer({ value: words })} />;
		if (ask.kind === "secret") return <SecretField label="Secret" busy={held} onSend={(words) => answer({ value: words })} />;
		/* pi's freeform sentinel is never a choice of its own: a select that
		   carries it also takes words, and the words are the desk's (ledger
		   269) — the ⋯ stands for them here. */
		const given = ask.options ?? [];
		const options = given.filter((option) => !isFreeformOption(option));
		const takesWords = options.length < given.length;
		const shown = options.length > OPTIONS_AT_MOST ? options.slice(0, OPTIONS_AT_MOST - 1) : options;
		return (
			<>
				{shown.map((option) => (
					<Press key={option} kind="quiet" size="sm" icon="check" title={option} busy={busy} disabled={held} onClick={() => void answer({ value: option })}>
						{clip(option, OPTION_CHARS)}
					</Press>
				))}
				{shown.length < options.length || takesWords ? <IconButton name="dots" label="More options" size={13} box={24} onClick={onOpen} /> : null}
			</>
		);
	};
	return (
		<span data-ask-answer="" className="flex min-w-0 items-center gap-[6px]" onKeyDownCapture={keepRowKeys}>
			{shape()}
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
