import { useMemo, type ReactNode } from "react";
import { ASKS_SHAPE } from "./lib/asks";
import { controlKey, type Controls, type IconName, menuGroups, type MenuEntry, type MenuItem, Press, type RegionProps, useRuntime } from "tend/kit";

import { openOutside, type OpenExternal } from "./lib/open-outside";
import { leadWordOf, pressInputOf, prRefOf, type DrawnRow } from "./presentation";
import { PRESS_LABEL } from "./view-presentation";
import type { Press as PressId } from "./view";


export type Stage = RegionProps["stage"];
export type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string };
export type Hands = { readonly openPr: (row: DrawnRow) => void; readonly openOutside: (url: string) => void; readonly openSession: (id: string) => void; readonly copy: (text: string) => void };

export const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { spec: "pencil", start: "bolt", open: "send", answer: "send", post: "send", stop: "square", unmute: "bell_off", retry: "refresh", retrySpec: "refresh" };

export const verbOn = (row: Pick<DrawnRow, "id">, id: string, label: string, icon: IconName, more: Partial<Pick<Verb, "action" | "input" | "danger" | "title">> = {}): Verb =>
	({ id, label, icon, action: id, input: { id: row.id }, ...more });

export const leadOf = (row: DrawnRow): Verb | null => {
	if (row.press === null || row.press === "answer") return null;
	return verbOn(row, row.press, PRESS_LABEL[row.press], PRESS_ICON[row.press], row.press === "stop" ? { danger: true } : { input: pressInputOf(row) });
};

export const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

export const leadPressOf = (row: DrawnRow, lead: Verb | null, controls: Controls, stage: Stage, hands: Hands): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} id={row.id} controls={controls} lead />;
	if (row.press === "answer") {
		return (
			<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={() => (row.askedOn === null || stage.openSession === undefined ? stage.open(row.id) : stage.openSession(row.askedOn, "replace", { atShape: ASKS_SHAPE }))}>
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

const muteVerbsOf = (row: DrawnRow): Verb[] => {
	if (!row.isMuted) return [verbOn(row, "notNow", "Not now", "bell_off", { title: "Keep the ticket off the page until you unmute it." })];
	return row.press === "unmute" ? [] : [verbOn(row, "unmute", "Unmute", "bell_off")];
};

const specLabelOf = (row: DrawnRow): string => (row.isSpecced ? "Spec again" : "Spec");

export const keepVerbOf = (row: DrawnRow): Verb => verbOn(row, "keep", "Spec stands", "check", { title: "The spec covers the change: the ticket is handled at today's text, without a worker." });

export const startVerbOf = (row: DrawnRow): Verb => verbOn(row, "start", "Start", "bolt");

const buildVerbOf = (row: DrawnRow): Verb =>
	row.buildsOnceSpecced
		? verbOn(row, "buildOnceSpecced", "Don't build once specced", "hand", { input: { id: row.id, on: false } })
		: verbOn(row, "buildOnceSpecced", "Build once specced", "wrench", { input: { id: row.id, on: true }, title: "Once its spec lands, a builder starts on the ticket, even with Starting off." });

export const hoverVerbsOf = (row: DrawnRow): Verb[] => [
	...(row.pending === null && !row.isInLoop && row.press !== "spec" && row.plate !== "notNow" ? [verbOn(row, "spec", specLabelOf(row), "pencil")] : []),
	...(row.changedSinceSpec && row.pending === null ? [keepVerbOf(row)] : []),
	...(row.pending === null && row.press !== "start" && row.whyNot.start.length === 0 && row.plate !== "notNow" ? [startVerbOf(row)] : []),
	...(row.draft === null ? [] : [verbOn(row, "discard", "Discard", "x", { danger: true })]),
	...(row.canSetBuildOnceSpecced ? [buildVerbOf(row)] : []),
	...muteVerbsOf(row),
	...(row.sessions.spec?.running === true && row.press !== "stop" ? [verbOn(row, "stop", "Stop", "square", { danger: true })] : []),
];

export const verbKey = (verb: Verb, id: string): string => controlKey(verb.id, id);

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

export const openingBeside = (hands: Hands) => (answer: object): string => {
	const { sessionId } = answer as { sessionId?: unknown };
	if (typeof sessionId === "string") hands.openSession(sessionId);
	return "";
};

export const isSpeccableWithMe = (row: DrawnRow): boolean =>
	!row.isSpecced && !row.isInLoop && row.pending === null && row.draft === null && row.sessions.spec?.running !== true && row.plate !== "notNow";

const specWithMeItemsOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuItem[] =>
	isSpeccableWithMe(row) ? [{ label: "Spec with me", onSelect: () => controls.run(controlKey("specWithMe", row.id), "specWithMe", { id: row.id }, openingBeside(hands)) }] : [];

const verbItemsOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuItem[] => [
	...hoverVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.id), verb.action, verb.input) })),
	...specWithMeItemsOf(row, controls, hands),
];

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
		if (stage.openDesk !== undefined) stage.openDesk({ station: pr.target?.station ?? "fixers", desk }, "beside");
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
