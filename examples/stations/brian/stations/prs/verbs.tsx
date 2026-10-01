// verbs.tsx — the verbs a row offers: the lead press at the line's end, the verbs under the pointer and in the ⋯, and the press that runs one with Brian's words. Imports presentation, view.

import type { ReactNode } from "react";
import { Confirm, controlKey, type Controls, type IconName, menuGroups, type MenuEntry, type MenuItem, Press } from "tend/kit";

import { openOutside, type OpenExternal } from "./lib/open-outside";
import { PRESS_LABEL, verbOf } from "./presentation";
import { isMergedRow, type Press as PressId, type Row } from "./view";

export type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string };

/* Every verb the page and the desk offer, spelled once: the lead reads ⌘K's (`leadOf`), the rest are made here. */
const MUTE_TITLE = { mine: "Hide this PR and pause automatic work until you unmute it. Pending reviews and questions still need your attention.", theirs: "Hide this PR and pause automatic work until its head changes or you unmute it. Pending reviews still need your attention." };
export const VERB = {
	fix: (pr: number): Verb => ({ id: "fix", label: "Fix", icon: "bolt", action: "fix", input: { pr } }),
	review: (pr: number): Verb => ({ id: "review", label: "Review", icon: "eye", action: "review", input: { pr } }),
	setDraft: (row: Row): Verb => ({ id: "set-draft", label: row.isDraft ? "Mark ready for review" : "Convert to draft", icon: "git", action: "set-draft", input: { pr: row.number, draft: !row.isDraft } }),
	mute: (row: Row): Verb => ({ id: "mute", label: "Mute", title: row.isMine ? MUTE_TITLE.mine : MUTE_TITLE.theirs, icon: "bell_off", action: "mute", input: { pr: row.number } }),
	unmute: (pr: number): Verb => ({ id: "unmute", label: "Unmute", icon: "bell_off", action: "unmute", input: { pr } }),
	stop: (pr: number): Verb => ({ id: "stop", label: "Stop", icon: "square", action: "stop", input: { pr }, danger: true }),
	post: (pr: number): Verb => ({ id: "post", label: "Post", icon: "send", action: "post", input: { pr } }),
	sendReview: (pr: number): Verb => ({ id: "send-review", label: "Send to worker", icon: "send", action: "send-review", input: { pr } }),
	discard: (pr: number): Verb => ({ id: "discard", label: "Discard", icon: "x", action: "discard", input: { pr }, danger: true }),
	cancelLand: (pr: number): Verb => ({ id: "cancel-land", label: "Cancel land", title: "Withdraw the land: auto merge goes off on every PR of it not yet merged.", icon: "square", action: "cancel-land", input: { pr }, danger: true }),
	close: (pr: number): Verb => ({ id: "close", label: "Close pull request", title: "Close it on GitHub without merging.", icon: "x", action: "close", input: { pr }, danger: true }),
	clearLand: (pr: number): Verb => ({ id: "clear-land", label: "Clear", title: "The land ended: its merged PRs and its end leave the page.", icon: "x", action: "clear-land", input: { pr } }),
};

/* Push and Post let held work go, so they wear the one glyph: the work is sent. */
const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { fix: "bolt", review: "eye", answer: "send", post: "send", push: "send", autoMerge: "merge", stop: "square", unmute: "bell_off" };

/** The press the row stands on, as the verb it dispatches — ⌘K's own verb (`verbOf`) with its glyph; Answer is no verb there either: its lead opens the desk, where the answer is typed (`leadPressOf`). */
export const leadOf = (row: Row): Verb | null => {
	const verb = verbOf(row);
	if (row.press === null || verb === null) return null;
	return { ...verb, input: verb.input ?? {}, icon: PRESS_ICON[row.press], ...(row.press === "stop" ? { danger: true as const } : {}) };
};

/* A row's press is the kit's 28px md with its hit box grown to 32 (P2's target, a list's look); a lead is 104px wide (Auto merge, the widest) with the glyph pinned at 10px and the word centred in the rest, so the glyphs stand in one column. */
export const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

/** What stands at the line's end: the verb's press, or on an Answer row (ruling 305) a lead in the same glyph and word with the desk behind it. */
export const leadPressOf = (row: Row, lead: Verb | null, controls: Controls, onOpen: () => void): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} pr={row.number} controls={controls} lead />;
	if (row.press !== "answer") return undefined;
	return (
		<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={onOpen}>
			{leadWord(PRESS_LABEL.answer)}
		</Press>
	);
};

/** The verbs under the pointer: Fix on his rows and Review on the others' where the lead does not already offer it and the lane would take the press — never a verb GitHub's facts refuse for good (nothing owed, not yours); a wait (CI not green, a parent owing a fix) takes the press and queues it — Mute or Unmute, Stop in red while a worker is on it; where Stop stands Mute does not, the worker runs regardless. */
export const hoverVerbsOf = (row: Row): Verb[] => (isMergedRow(row) ? [] : openVerbsOf(row));

const openVerbsOf = (row: Row): Verb[] => [
	...(row.isMine ? [VERB.setDraft(row)] : []),
	...(!row.pending && row.press !== "fix" && row.whyNot.fix.length === 0 ? [VERB.fix(row.number)] : []),
	...(!row.pending && row.press !== "review" && row.whyNot.review.length === 0 ? [VERB.review(row.number)] : []),
	...(row.isMuted || row.plate === "working" ? [] : [VERB.mute(row)]),
	...(row.isMuted && row.press !== "unmute" ? [VERB.unmute(row.number)] : []),
	...(row.session?.running === true && row.press !== "stop" ? [VERB.stop(row.number)] : []),
];

export const verbKey = (verb: Verb, pr: number): string => controlKey(verb.id, String(pr));
/** The failure the controls hold for a verb on this row, if its last press failed. */
export const failureOf = (controls: Controls, pr: number) => (verb: Verb): string | undefined => controls.state(verbKey(verb, pr)).failure;

export const runWithWords = (controls: Controls, key: string, action: string, input: object, onSent: (() => void) | undefined): void =>
	controls.run(key, action, input, () => {
		onSent?.();
		return "";
	});

const LAUNCHES: ReadonlySet<string> = new Set(["fix", "review"]);
const instructed = (verb: Verb, instruction: string | undefined): object => {
	const text = instruction?.trim() ?? "";
	return text === "" || !LAUNCHES.has(verb.id) ? verb.input : { ...verb.input, instruction: text };
};

export function VerbPress({ verb, pr, controls, kind, instruction, onRun, lead = false }: { readonly verb: Verb; readonly pr: number; readonly controls: Controls; readonly kind?: "primary" | "quiet" | "ghost"; readonly instruction?: string; readonly onRun?: () => void; readonly lead?: boolean }) {
	const key = verbKey(verb, pr);
	const state = controls.state(key);
	return (
		<Press
			kind={kind ?? (verb.danger ? "danger" : "quiet")}
			size={lead ? "md" : "comfortable"}
			icon={verb.icon}
			busy={state.busy === true}
			{...(lead ? { className: LEAD } : {})}
			{...((state.failure ?? verb.title) === undefined ? {} : { title: state.failure ?? verb.title })}
			onClick={() => runWithWords(controls, key, verb.action, instructed(verb, instruction), onRun)}
		>
			{lead ? leadWord(verb.label) : verb.label}
		</Press>
	);
}

/** The land's own verb on a PR it holds: Cancel land while it stands, Clear once it ended. */
const landVerbsOf = (row: Row): Verb[] => {
	if (row.land === null) return [];
	return [row.land.hasEnded ? VERB.clearLand(row.number) : VERB.cancelLand(row.number)];
};

/** The ⋯ offers what the pointer does, and the land's verb where a land holds the PR. */
const menuVerbsOf = (row: Row): Verb[] => [...hoverVerbsOf(row), ...landVerbsOf(row)];

export const verbItemsOf = (row: Row, controls: Controls): MenuItem[] =>
	menuVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.number), verb.action, verb.input) }));

export const copyNumberItem = (row: Row): MenuItem => ({ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.number}`) });

/** Close stands on his own open PR only (answer 12, 2026-10-01): GitHub closes it unmerged. */
export const closeVerbsOf = (row: Row): Verb[] => (row.isMine && !isMergedRow(row) ? [VERB.close(row.number)] : []);

/** The row's ⋯ in groups (R9): its verbs · GitHub · Copy · and last, in red, Close, which asks first (`onClose`). */
export const rowMenuOf = (row: Row, controls: Controls, openExternal: OpenExternal, onClose: () => void): MenuEntry[] =>
	menuGroups(
		verbItemsOf(row, controls),
		[{ label: "Open on GitHub", onSelect: () => openOutside(openExternal, row.url) }],
		[copyNumberItem(row)],
		closeVerbsOf(row).map((verb) => ({ label: verb.label, danger: true, onSelect: onClose })),
	);

/** Close's question before it reaches GitHub: the PR closes without merging. */
export function CloseConfirm({ row, controls, onDone }: { readonly row: Row; readonly controls: Controls; readonly onDone: () => void }) {
	const verb = VERB.close(row.number);
	return (
		<Confirm
			title={`Close #${row.number} without merging?`}
			verb={verb.label}
			danger
			onCancel={onDone}
			onConfirm={() => {
				controls.run(verbKey(verb, row.number), verb.action, { ...verb.input, confirmed: true });
				onDone();
			}}
		>
			<p>GitHub closes it unmerged. Its branch and commits stay, and it can be reopened on GitHub.</p>
		</Confirm>
	);
}
