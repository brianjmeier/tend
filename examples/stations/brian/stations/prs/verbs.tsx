
import type { ReactNode } from "react";
import { Confirm, type Controls, IconButton, menuGroups, type MenuEntry, type MenuItem, Press, type PressKind } from "tend/kit";

import { controlOf, isAutoMergeOn } from "./intents";
import { openOutside, type OpenExternal } from "./lib/open-outside";
import { PRESS, VERB } from "./view-presentation";
import type { Row, Verb } from "./view";

export const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] @max-[640px]/prs:w-8 @max-[640px]/prs:justify-center @max-[640px]/prs:px-0 ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center @max-[640px]/prs:sr-only">{word}</span>;

export type LeadKind = Extract<PressKind, "primary" | "ghost">;

export const leadPressOf = (row: Row, lead: Verb | null, controls: Controls, kind: LeadKind, onOpen: () => void): ReactNode | undefined => {
	if (lead?.id === "stop" && kind === "ghost") return <StopPress pr={row.number} verb={lead} controls={controls} />;
	if (lead !== null) return <VerbPress verb={lead} pr={row.number} controls={controls} kind={kind} lead />;
	if (row.press !== "answer") return undefined;
	return (
		<Press kind={kind} size="md" icon={PRESS.answer.icon} className={LEAD} onClick={onOpen}>
			{leadWord(PRESS.answer.label)}
		</Press>
	);
};

function StopPress({ pr, verb, controls }: { readonly pr: number; readonly verb: Verb; readonly controls: Controls }) {
	const key = verbKey(verb, pr);
	return <IconButton name={verb.icon} label={verb.label} size={14} busy={controls.state(key).busy === true} className={HIT_32} onClick={() => controls.run(key, verb.action, verb.input)} />;
}

export const leadItemsOf = (row: Row, lead: Verb | null, controls: Controls, onOpen: () => void): MenuItem[] => {
	if (lead !== null) return [{ label: lead.label, danger: lead.danger === true, onSelect: () => controls.run(verbKey(lead, row.number), lead.action, lead.input) }];
	return row.press === "answer" ? [{ label: PRESS.answer.label, onSelect: onOpen }] : [];
};

export const hoverVerbsOf = (row: Row): Verb[] => [
	...(!row.pending && row.press !== "fix" && row.whyNot.fix.length === 0 ? [VERB.fix(row.number)] : []),
	...(!row.pending && row.press !== "review" && row.whyNot.review.length === 0 ? [VERB.review(row.number)] : []),
	...(row.botPause === null ? [] : [VERB.dismissFindings(row.number)]),
	...(row.isMuted || row.isWorking ? [] : [VERB.mute(row)]),
	...(row.isMuted && row.press !== "unmute" ? [VERB.unmute(row.number)] : []),
	...(row.session?.running === true && row.press !== "stop" ? [VERB.stop(row.number)] : []),
	...(row.canSendToWorkers ? [VERB.toWorkers(row.number)] : []),
	...row.settleLanes.flatMap((lane) => [VERB.settle(row.number, lane, "never-ran"), VERB.settle(row.number, lane, "ran")]),
];

const autoMergeVerbOf = (row: Row): Verb => {
	const on = isAutoMergeOn(row);
	return { id: "set-auto-merge", label: on ? "Turn auto-merge off" : "Turn auto-merge on", icon: "merge", action: "auto-merge", input: { pr: row.number, on: !on } };
};

export const settingVerbsOf = (row: Row): Verb[] => (row.isMine ? [VERB.setDraft(row), autoMergeVerbOf(row)] : []);

export const verbKey = (verb: Verb, pr: number): string => controlOf(verb.action, pr);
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

export function VerbPress({ verb, pr, controls, kind, instruction, onRun, lead = false }: { readonly verb: Verb; readonly pr: number; readonly controls: Controls; readonly kind?: Extract<PressKind, "primary" | "quiet" | "ghost">; readonly instruction?: string; readonly onRun?: () => void; readonly lead?: boolean }) {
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

const itemsOf = (verbs: readonly Verb[], row: Row, controls: Controls): MenuItem[] =>
	verbs.map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.number), verb.action, verb.input) }));

export const verbItemsOf = (row: Row, controls: Controls): MenuItem[] => itemsOf(hoverVerbsOf(row), row, controls);

export const settingItemsOf = (row: Row, controls: Controls): MenuItem[] => itemsOf(settingVerbsOf(row), row, controls);

export const copyNumberItem = (row: Row): MenuItem => ({ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.number}`) });

export const closeVerbsOf = (row: Row): Verb[] => (row.isMine ? [VERB.close(row.number)] : []);

export const rewriteVerbsOf = (row: Row): Verb[] => (row.isMine ? [VERB.rebase(row), VERB.squash(row)] : []);

export const rewriteItemsOf = (row: Row, controls: Controls): MenuItem[] => itemsOf(rewriteVerbsOf(row), row, controls);

export const rowMenuOf = (row: Row, controls: Controls, openExternal: OpenExternal, onClose: () => void, lead: readonly MenuItem[]): MenuEntry[] =>
	menuGroups(
		[...lead, ...verbItemsOf(row, controls)],
		settingItemsOf(row, controls),
		rewriteItemsOf(row, controls),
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
