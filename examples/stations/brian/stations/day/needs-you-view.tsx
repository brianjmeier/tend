import { useState } from "react";
import { Confirm, ContextMenu, controlKey, type Controls, Icon, IconButton, type MenuEntry, type MenuItem, Plate, Press, Refusal, Row } from "tend/kit";

import { messageOf } from "./lib/errors";
import { NEEDS_FOLD_AT, SNOOZE_WORDS, SNOOZES, type DrawnElsewhere, type DrawnMenuItem, type DrawnNeed, type DrawnNeedGroup, type DrawnNeedsYou, type DrawnPress, type DrawnTarget, type Hop } from "./presentation";

/* Needs you (the needs-you rulings): one plate above the timeline, a group per station by its name and icon, each folded at six. A row's lead is its own verb, ↗ the hop to the agent on it, ⋯ its own entries, then every other agent involved, Talk to Day last, then Snooze and Dismiss where nobody waits on it. Pressing or opening a row marks it seen; nothing leaves the list because it was read. Take all, in a group's ⋯, presses every row's own lead in turn, the way Brian's own press would. */

type Dispatch = (action: string, input: object) => Promise<object>;
type At = { readonly x: number; readonly y: number };

export type NeedsYouHands = {
	readonly controls: Controls;
	readonly dispatch: Dispatch;
	/** Another station's own action, pressed as Brian (the stage's `dispatchStation`); absent in a harness. */
	readonly dispatchStation?: (station: string, action: string, input: object) => Promise<object>;
	readonly openHop: (hop: Hop) => void;
	readonly openTarget: (target: DrawnTarget) => void;
	readonly openHref: (href: string) => void;
};

const inputOf = (target: string, extra: Readonly<Record<string, unknown>> = {}): object => ({ ...(target === "" ? {} : { id: target }), ...extra });

/** The id a row's own entry is pressed with: its `subject` where it names one, else the row's target. */
const subjectOf = (row: DrawnNeed, item: DrawnMenuItem): string => item.subject ?? row.target;

const isTakeable = (row: DrawnNeed): boolean => row.lead !== null && row.lead.reason === undefined;

/** What the page asks before a press that declares a confirmation: yes or no. */
type Ask = (question: string) => Promise<boolean>;

const NO_STATION_HAND = "This page cannot press another station's action here; open that station and press it there.";

/** A lead that is another station's own action (ADR 2026-10-01, one action seam): its confirmation asked first, pressed as Brian through that station's own route, then Day told. False when he said no. */
const pressElsewhere = async (hands: NeedsYouHands, ask: Ask, press: DrawnPress & { readonly elsewhere: DrawnElsewhere }, row: DrawnNeed): Promise<boolean> => {
	if (hands.dispatchStation === undefined) throw new Error(NO_STATION_HAND);
	const { station, confirm, after } = press.elsewhere;
	if (confirm !== undefined && !(await ask(confirm.question))) return false;
	await hands.dispatchStation(station, press.action, { ...inputOf(row.target, row.input), ...(confirm === undefined ? {} : { [confirm.field]: true }) });
	if (after !== undefined) await hands.dispatch(after, inputOf(row.target));
	return true;
};

const isElsewhere = (press: DrawnPress): press is DrawnPress & { readonly elsewhere: DrawnElsewhere } => press.elsewhere !== undefined;

/** A row's lead as Take all and the row's glyph press it: Day's own action, or another station's. */
const pressLead = (hands: NeedsYouHands, ask: Ask, row: DrawnNeed): Promise<unknown> =>
	isElsewhere(row.lead!) ? pressElsewhere(hands, ask, row.lead, row) : hands.dispatch(row.lead!.action, inputOf(row.target, row.input));

/** What Take all takes, and why it cannot when there is nothing to take. */
const NOTHING_TO_TAKE = "No row here has a press of its own to take; each waits on an answer or a look.";

const hopEntryOf = (hop: Hop, open: (hop: Hop) => void): MenuItem =>
	hop.reason === undefined ? { label: hop.label, onSelect: () => open(hop) } : { label: hop.label, disabled: true, title: hop.reason };

const waitingOf = (item: DrawnMenuItem): Pick<MenuItem, "disabled" | "title"> => (item.reason === undefined ? {} : { disabled: true, title: item.reason });

function NeedRow({ row, hands, see, ask }: { readonly row: DrawnNeed; readonly hands: NeedsYouHands; readonly see: (row: DrawnNeed) => void; readonly ask: Ask }) {
	const [moreAt, setMoreAt] = useState<At | null>(null);
	const [elsewhere, setElsewhere] = useState<{ busy: boolean; failure: string }>({ busy: false, failure: "" });
	const { controls } = hands;
	const pressing = (work: () => Promise<unknown>) => {
		see(row);
		setElsewhere({ busy: true, failure: "" });
		void work().then(() => setElsewhere({ busy: false, failure: "" }), (error: unknown) => setElsewhere({ busy: false, failure: messageOf(error) }));
	};
	const idFor = (target: string): string => (target === "" ? row.id : target);
	const run = (action: string, target: string, extra: Readonly<Record<string, unknown>> = {}) => {
		see(row);
		controls.run(controlKey(action, idFor(target)), action, inputOf(target, extra));
	};
	const own = (item: DrawnMenuItem): MenuItem => {
		const entry = { label: item.label, danger: item.danger === true, ...waitingOf(item) };
		if (item.opens !== undefined) return { ...entry, onSelect: () => { see(row); hands.openTarget(item.opens!); } };
		if (item.href !== undefined) return { ...entry, onSelect: () => { see(row); hands.openHref(item.href!); } };
		if (item.picks !== undefined) {
			const { field, options, verb } = item.picks;
			return { ...entry, picks: { options, verb, onPick: (values) => run(item.action, subjectOf(row, item), { [field]: values }) } };
		}
		if (item.elsewhere !== undefined) {
			const { station, input } = item.elsewhere;
			return { ...entry, onSelect: () => pressing(async () => {
				if (hands.dispatchStation === undefined) throw new Error(NO_STATION_HAND);
				await hands.dispatchStation(station, item.action, input);
			}) };
		}
		if (item.choice !== undefined) {
			const { field, options } = item.choice;
			return { ...entry, choice: { value: "", options, onChoose: (value) => run(item.action, subjectOf(row, item), { [field]: value }) } };
		}
		return { ...entry, onSelect: () => run(item.action, subjectOf(row, item)) };
	};
	const hop = (target: Hop) => {
		see(row);
		hands.openHop(target);
	};
	const leaving: MenuItem[] = [
		...(row.canSnooze ? SNOOZES.map((until): MenuItem => ({ label: SNOOZE_WORDS[until], onSelect: () => run("snoozeNeed", "", { id: row.id, until }) })) : []),
		...(row.canDismiss ? [{ label: "Dismiss", danger: true, onSelect: () => run("dismissNeed", "", { id: row.id }) }] : []),
	];
	const menu: MenuEntry[] = [row.menu.map(own), row.hop.others.map((other) => hopEntryOf(other, hop)), leaving]
		.filter((group) => group.length > 0)
		.flatMap((group, index): MenuEntry[] => (index === 0 ? group : [{ separator: true }, ...group]));
	const lead = row.lead === null ? null : (
		<IconButton name={row.lead.icon} label={row.lead.label} size={13} box={24} busy={elsewhere.busy || controls.state(controlKey(row.lead.action, idFor(row.target))).busy === true}
			{...(row.lead.reason === undefined ? {} : { disabled: true, reason: row.lead.reason })}
			onClick={() => (isElsewhere(row.lead!) ? pressing(() => pressLead(hands, ask, row)) : run(row.lead!.action, row.target, row.input))} />
	);
	const arrow = <IconButton name="arrow_ur" label={row.hop.lead.label} size={13} box={24} {...(row.hop.lead.reason === undefined ? {} : { disabled: true, reason: row.hop.lead.reason })} onClick={() => hop(row.hop.lead)} />;
	const pressTitle = (event: { readonly target: EventTarget }) => {
		if ((event.target as Element).closest("button, [role='menu']") !== null) return;
		see(row);
		if (row.opens !== undefined) hands.openTarget(row.opens);
	};
	const actions = [...(row.lead === null ? [] : [row.lead.action]), ...row.menu.map((item) => item.action), "snoozeNeed", "dismissNeed"];
	return (
		<div data-need={row.id} data-new={row.isNew ? "" : undefined} data-blocked={row.isBlocked ? "" : undefined} onClick={pressTitle}>
			<Row name={row.title} state={row.isBlocked ? "needs" : "resting"} word={row.word} age={row.age} hand={row.headline} chips={row.isNew ? ["New"] : []}
				lead={<span className="inline-flex items-center">{lead}{arrow}</span>} atRest="more" menuOpen={moreAt !== null} onMore={(event) => setMoreAt({ x: event.clientX, y: event.clientY })} />
			<div className="pl-3 empty:hidden">
				{actions.map((action) => <Refusal key={action} text={controls.state(controlKey(action, action.endsWith("Need") ? row.id : idFor(row.target))).failure} />)}
				<Refusal text={elsewhere.failure} />
			</div>
			<ContextMenu items={menu} at={moreAt} label={`More on ${row.title}`} onClose={() => setMoreAt(null)} />
		</div>
	);
}

function NeedGroup({ group, hands, see, ask }: { readonly group: DrawnNeedGroup; readonly hands: NeedsYouHands; readonly see: (row: DrawnNeed) => void; readonly ask: Ask }) {
	const [isUnfolded, setIsUnfolded] = useState(false);
	const [moreAt, setMoreAt] = useState<At | null>(null);
	const [taking, setTaking] = useState(false);
	const [refusals, setRefusals] = useState<readonly string[]>([]);
	const shown = isUnfolded ? group.rows : group.rows.slice(0, NEEDS_FOLD_AT);
	const takeable = group.rows.filter(isTakeable);
	/* Each row through its own path, one after the other, as Brian's press on it would go: one that is refused says so and the rest go on. */
	const takeAll = async () => {
		setTaking(true);
		setRefusals([]);
		const refused: string[] = [];
		for (const row of takeable) {
			see(row);
			try {
				await pressLead(hands, ask, row);
			} catch (error) {
				refused.push(`${row.title}: ${messageOf(error)}`);
			}
		}
		setRefusals(refused);
		setTaking(false);
	};
	const menu: MenuEntry[] = [takeable.length === 0 ? { label: "Take all", disabled: true, title: NOTHING_TO_TAKE } : { label: `Take all · ${takeable.length}`, onSelect: () => { void takeAll(); } }];
	return (
		<div data-need-group={group.station.id} className="mt-1">
			<div data-need-group-head="" className="flex h-7 items-center gap-2 px-[10px]">
				<Icon name={group.station.icon} size={13} className="text-muted" />
				<span data-eyebrow="" className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">{group.station.title}</span>
				<span data-count="" className="font-mono text-fact text-muted">{group.rows.length}</span>
				{group.newCount === 0 ? null : <span data-facts="" className="font-mono text-fact text-faint">{`${group.newCount} new`}</span>}
				<span className="ml-auto flex items-center">
					<IconButton name="dots" label={`More on the ${group.station.title} group`} size={13} box={24} tone="faint" busy={taking} active={moreAt !== null} onClick={(event) => setMoreAt({ x: event.clientX, y: event.clientY })} />
				</span>
			</div>
			{shown.map((row) => <NeedRow key={row.id} row={row} hands={hands} see={see} ask={ask} />)}
			{group.rows.length > NEEDS_FOLD_AT ? (
				<div className="pl-[10px]">
					<Press kind="quiet" size="sm" icon={isUnfolded ? "chevron_d" : "chevron_r"} onClick={() => setIsUnfolded(!isUnfolded)}>{isUnfolded ? "Fewer" : `+ ${group.rows.length - NEEDS_FOLD_AT} more`}</Press>
				</div>
			) : null}
			<div className="pl-3 empty:hidden">{refusals.map((text) => <Refusal key={text} text={text} />)}</div>
			<ContextMenu items={menu} at={moreAt} label={`More on the ${group.station.title} group`} onClose={() => setMoreAt(null)} />
		</div>
	);
}

/** Needs you, as a plate: its total and how many are new in its head, then each station's group. */
export function NeedsYouList({ needs, hands }: { readonly needs: DrawnNeedsYou; readonly hands: NeedsYouHands }) {
	const [isOpen, setIsOpen] = useState(true);
	const [asking, setAsking] = useState<{ readonly question: string; readonly resolve: (isYes: boolean) => void } | null>(null);
	const ask: Ask = (question) => new Promise((resolve) => setAsking({ question, resolve }));
	const answer = (isYes: boolean) => {
		asking?.resolve(isYes);
		setAsking(null);
	};
	if (needs.total === 0) return null;
	const see = (row: DrawnNeed) => {
		if (row.isNew) void hands.dispatch("seeNeeds", { ids: [row.id] }).catch(() => undefined);
	};
	return (
		<section data-needs-you="" className="mb-2 ml-[60px] phone:ml-0">
			<Plate label="Needs you" count={needs.total} {...(needs.newCount === 0 ? {} : { facts: [{ word: "new", count: needs.newCount }] })} open={isOpen} onToggle={() => setIsOpen(!isOpen)} />
			{isOpen ? needs.groups.map((group) => <NeedGroup key={group.station.id} group={group} hands={hands} see={see} ask={ask} />) : null}
			{asking === null ? null : (
				<Confirm title={asking.question} verb="Confirm" onConfirm={() => answer(true)} onCancel={() => answer(false)}>
					It runs that station's own action as you.
				</Confirm>
			)}
		</section>
	);
}
