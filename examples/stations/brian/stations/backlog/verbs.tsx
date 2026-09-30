import { useMemo, type ReactNode } from "react";
import { controlKey, type Controls, type IconName, menuGroups, type MenuEntry, type MenuItem, Press, type RegionProps, useRuntime } from "tend/kit";

import { openOutside, type OpenExternal } from "./lib/open-outside";
import { leadWordOf, PRESS_LABEL, prRefOf, type DrawnRow } from "./presentation";
import type { Press as PressId } from "./view";

/* The row's verbs and how they are pressed: the lead at the line's end, the verbs under the pointer and in ⋯, the press that runs one under its own key, and the hands that open a PR, a url, a session beside the page or the clipboard. */

export type Stage = RegionProps["stage"];
export type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string };
export type Hands = { readonly openPr: (row: DrawnRow) => void; readonly openOutside: (url: string) => void; readonly openSession: (id: string) => void; readonly copy: (text: string) => void };

/* Open and Post let held work go, so they wear the one glyph: the work is sent. */
export const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { spec: "pencil", start: "bolt", open: "send", answer: "send", post: "send", stop: "square", unmute: "bell_off" };

/** A verb on the row: the action it dispatches is its id unless said otherwise. */
export const verbOn = (row: Pick<DrawnRow, "id">, id: string, label: string, icon: IconName, more: Partial<Pick<Verb, "action" | "input" | "danger" | "title">> = {}): Verb =>
	({ id, label, icon, action: id, input: { id: row.id }, ...more });

/** The press the row stands on, as the verb it dispatches — with its glyph; Answer is no verb: its lead opens the desk, where the ask is answered. */
export const leadOf = (row: DrawnRow): Verb | null => {
	if (row.press === null || row.press === "answer") return null;
	return verbOn(row, row.press, PRESS_LABEL[row.press], PRESS_ICON[row.press], row.press === "stop" ? { danger: true } : {});
};

export const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

/** What stands at the line's end: the verb's press; on an Answer row a lead in the same glyph with the desk behind it; on an In review row whose builder opened a PR, Open PR. */
export const leadPressOf = (row: DrawnRow, lead: Verb | null, controls: Controls, stage: Stage, hands: Hands): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} id={row.id} controls={controls} lead />;
	if (row.press === "answer") {
		return (
			<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={() => stage.open(row.id)}>
				{leadWord(PRESS_LABEL.answer)}
			</Press>
		);
	}
	if (leadWordOf(row) === "Open PR") {
		return (
			<Press kind="quiet" size="md" icon="git" className={LEAD} onClick={() => hands.openPr(row)}>
				{leadWord("Open PR")}
			</Press>
		);
	}
	return undefined;
};

/** Not now on a listed row; Unmute on a muted one where the lead is not already Unmute. */
const muteVerbsOf = (row: DrawnRow): Verb[] => {
	if (!row.isMuted) return [verbOn(row, "notNow", "Not now", "bell_off", { title: "Keep the ticket off the page until you unmute it." })];
	return row.press === "unmute" ? [] : [verbOn(row, "unmute", "Unmute", "bell_off")];
};

const specLabelOf = (row: DrawnRow): string => (row.isSpecced ? "Spec again" : "Spec");

/** Spec stands: Brian's word that what changed since the spec is no change to it — the ticket is handled at today's text, no worker, no comment. */
export const keepVerbOf = (row: DrawnRow): Verb => verbOn(row, "keep", "Spec stands", "check", { title: "The spec covers the change: the ticket is handled at today's text, without a worker." });

export const startVerbOf = (row: DrawnRow): Verb => verbOn(row, "start", "Start", "bolt");

/** The verbs under the pointer: Spec and Start where the lead does not already offer them and the lane would take the press, Spec stands on a ticket changed since its spec, Discard beside a draft, Not now or Unmute, Stop in red while the spec worker runs. */
export const hoverVerbsOf = (row: DrawnRow): Verb[] => [
	...(row.pending === null && row.press !== "spec" && row.plate !== "notNow" ? [verbOn(row, "spec", specLabelOf(row), "pencil")] : []),
	...(row.changedSinceSpec && row.pending === null ? [keepVerbOf(row)] : []),
	...(row.pending === null && row.press !== "start" && row.whyNot.start.length === 0 && row.plate !== "notNow" ? [startVerbOf(row)] : []),
	...(row.draft === null ? [] : [verbOn(row, "discard", "Discard", "x", { danger: true })]),
	...muteVerbsOf(row),
	...(row.sessions.spec?.running === true && row.press !== "stop" ? [verbOn(row, "stop", "Stop", "square", { danger: true })] : []),
];

export const verbKey = (verb: Verb, id: string): string => controlKey(verb.id, id);

/** An action on the ticket, run under its own key. */
export const dispatchOn = (controls: Controls, id: string) => (action: string, input: object): void => { controls.run(controlKey(action, id), action, input); };

export const runWithWords = (controls: Controls, key: string, action: string, input: object, onSent: (() => void) | undefined): void =>
	controls.run(key, action, input, () => {
		onSent?.();
		return "";
	});

const LAUNCHES: ReadonlySet<string> = new Set(["spec", "start"]);
const instructed = (verb: Verb, instruction: string | undefined): object => {
	const text = instruction?.trim() ?? "";
	return text === "" || !LAUNCHES.has(verb.id) ? verb.input : { ...verb.input, instruction: text };
};

export function VerbPress({ verb, id, controls, kind, instruction, onRun, lead = false }: { readonly verb: Verb; readonly id: string; readonly controls: Controls; readonly kind?: "primary" | "quiet" | "ghost"; readonly instruction?: string; readonly onRun?: () => void; readonly lead?: boolean }) {
	const key = verbKey(verb, id);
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

/** A press whose answer names a spec conversation: it opens beside the page once Backlog has it. */
export const openingBeside = (hands: Hands) => (answer: object): string => {
	const { sessionId } = answer as { sessionId?: unknown };
	if (typeof sessionId === "string") hands.openSession(sessionId);
	return "";
};

/** Spec with me: on a ticket with no spec, nothing waiting on it and no spec worker running — a conversation beside the lane, never over it. */
export const isSpeccableWithMe = (row: DrawnRow): boolean =>
	!row.isSpecced && row.pending === null && row.draft === null && row.sessions.spec?.running !== true && row.plate !== "notNow";

const specWithMeItemsOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuItem[] =>
	isSpeccableWithMe(row) ? [{ label: "Spec with me", onSelect: () => controls.run(controlKey("specWithMe", row.id), "specWithMe", { id: row.id }, openingBeside(hands)) }] : [];

const verbItemsOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuItem[] => [
	...hoverVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.id), verb.action, verb.input) })),
	...specWithMeItemsOf(row, controls, hands),
];

/** The row's ⋯ in three groups: its verbs and Spec with me · Open in Linear / Open #PR · Copy id. */
export const rowMenuOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuEntry[] => {
	const pr = prRefOf(row);
	return menuGroups(
		verbItemsOf(row, controls, hands),
		[
			...(row.url === null ? [] : [{ label: "Open in Linear", onSelect: () => hands.openOutside(row.url as string) }]),
			...(pr === null ? [] : [{ label: `Open ${pr.id}`, onSelect: () => hands.openPr(row) }]),
		],
		[{ label: "Copy id", onSelect: () => hands.copy(row.id) }],
	);
};

const handsOf = (stage: Stage, openExternal: OpenExternal): Hands => ({
	openPr: (row) => {
		const pr = prRefOf(row);
		if (pr === null) return;
		const desk = pr.id.replace(/^#/, "");
		if (stage.openDesk !== undefined) stage.openDesk({ station: "prs", desk }, "beside");
		else if (pr.url !== undefined) openOutside(openExternal, pr.url);
	},
	openOutside: (url) => openOutside(openExternal, url),
	openSession: (id) => stage.openSession?.(id, "beside"),
	copy: (text) => void navigator.clipboard?.writeText(text),
});

export const useHands = (stage: Stage): Hands => {
	const { openExternal } = useRuntime();
	return useMemo(() => handsOf(stage, openExternal), [stage, openExternal]);
};
