
import type { ReactNode } from "react";
import { Confirm, controlKey, type Controls, type IconName, menuGroups, type MenuEntry, type MenuItem, Press } from "tend/kit";

import { openOutside, type OpenExternal } from "./lib/open-outside";
import { PRESS_LABEL, verbOf } from "./presentation";
import { isMergedRow, VERB, type Press as PressId, type Row, type Verb } from "./view";

const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { fix: "bolt", review: "eye", answer: "send", post: "send", push: "send", autoMerge: "merge", stop: "square", unmute: "bell_off" };

export const leadOf = (row: Row): Verb | null => {
	const verb = verbOf(row);
	if (row.press === null || verb === null) return null;
	return { ...verb, input: verb.input ?? {}, icon: PRESS_ICON[row.press], ...(row.press === "stop" ? { danger: true as const } : {}) };
};

export const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

export const leadPressOf = (row: Row, lead: Verb | null, controls: Controls, onOpen: () => void): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} pr={row.number} controls={controls} lead />;
	if (row.press !== "answer") return undefined;
	return (
		<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={onOpen}>
			{leadWord(PRESS_LABEL.answer)}
		</Press>
	);
};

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

const landVerbsOf = (row: Row): Verb[] => {
	if (row.land === null) return [];
	return [row.land.hasEnded ? VERB.clearLand(row.number) : VERB.cancelLand(row.number)];
};

const menuVerbsOf = (row: Row): Verb[] => [...hoverVerbsOf(row), ...landVerbsOf(row)];

export const verbItemsOf = (row: Row, controls: Controls): MenuItem[] =>
	menuVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.number), verb.action, verb.input) }));

export const copyNumberItem = (row: Row): MenuItem => ({ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.number}`) });

export const closeVerbsOf = (row: Row): Verb[] => (row.isMine && !isMergedRow(row) ? [VERB.close(row.number)] : []);

export const rowMenuOf = (row: Row, controls: Controls, openExternal: OpenExternal, onClose: () => void): MenuEntry[] =>
	menuGroups(
		verbItemsOf(row, controls),
		[{ label: "Open on GitHub", onSelect: () => openOutside(openExternal, row.url) }],
		[copyNumberItem(row)],
		closeVerbsOf(row).map((verb) => ({ label: verb.label, danger: true, onSelect: onClose })),
	);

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
