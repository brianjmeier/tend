import { useState } from "react";
import { Icon, Press, Refusal, Switch } from "tend/kit";

import type { DrawnReach, DrawnReachAction, DrawnReachGroup } from "./assistant-reach";
import { messageOf } from "./lib/errors";

type Dispatch = (action: string, input: object) => Promise<object>;
/** What a switch was just asked to show, by operation, until the draw says it or a refusal takes it back. */
type Asked = Readonly<Record<string, boolean>>;

const ROW = "grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3";

const isAllowedNow = (asked: Asked, action: DrawnReachAction): boolean => asked[action.operation] ?? action.isAllowed;

/** A group switch stands where its switchable actions stand: on when all are, off when none is, mixed between. */
const groupSwitchOf = (asked: Asked, group: DrawnReachGroup): boolean | "mixed" => {
	const switched = group.actions.filter((action) => action.held === "").map((action) => isAllowedNow(asked, action));
	if (switched.length > 0 && switched.every(Boolean)) return true;
	return switched.some(Boolean) ? "mixed" : false;
};

/** The state word or the switch at a row's end: a held action says who holds it, a switchable one flips. */
function SwitchCell({ held, on, title, onFlip }: { readonly held: string; readonly on: boolean | "mixed"; readonly title: string; readonly onFlip: (on: boolean) => void }) {
	if (held !== "") return <span data-held="" className="text-note text-muted">{held}</span>;
	return <Switch label="" on={on} title={title} onFlip={onFlip} />;
}

function ReachGroup({ group, asked, flip }: { readonly group: DrawnReachGroup; readonly asked: Asked; readonly flip: (operations: readonly string[], isAllowed: boolean) => void }) {
	const [isOpen, setIsOpen] = useState(false);
	const on = group.actions.filter((action) => isAllowedNow(asked, action)).length;
	const isOneStation = new Set(group.actions.map((action) => action.station)).size === 1;
	return (
		<div data-reach-group={group.id} className="border-t border-line py-1">
			<div className={ROW}>
				<div className="min-w-0 py-1">
					<div className="text-row-title font-medium text-ink">{group.title}</div>
					<div className="text-note text-muted">{group.headline}</div>
				</div>
				<SwitchCell held={group.held} on={groupSwitchOf(asked, group)} title={group.title} onFlip={(isAllowed) => flip(group.operations, isAllowed)} />
			</div>
			<div className="px-1">
				<Press kind="ghost" size="sm" icon={isOpen ? "chevron_d" : "chevron_r"} onClick={() => setIsOpen(!isOpen)}>
					{`${on} of ${group.actions.length} on`}
				</Press>
			</div>
			{isOpen ? group.actions.map((action) => (
				<div key={action.operation} data-reach-action={action.operation} className={ROW}>
					<span className="min-w-0 truncate text-ui text-ink">
						{action.title}
						{isOneStation ? null : <span className="text-muted">{` · ${action.station}`}</span>}
					</span>
					<SwitchCell held={action.held} on={isAllowedNow(asked, action)} title={`${action.station} · ${action.title}`} onFlip={(isAllowed) => flip([action.operation], isAllowed)} />
				</div>
			)) : null}
		</div>
	);
}

/** What the assistant may do (DAY-08): what it does today in plain words, then a few groups each switched as one — on, the assistant calls them under Day's reviewed grant; off, it proposes them for Brian's Take — each with its full list behind a disclosure. A switch shows what was asked at once; a refusal puts it back and says why. */
export function AssistantReachPicker({ reach, dispatch }: { readonly reach: DrawnReach; readonly dispatch: Dispatch }) {
	const [asked, setAsked] = useState<Asked>({});
	const [refusal, setRefusal] = useState("");
	const flip = (operations: readonly string[], isAllowed: boolean) => {
		const without = (current: Asked): Asked => Object.fromEntries(Object.entries(current).filter(([operation]) => !operations.includes(operation)));
		setRefusal("");
		setAsked((current) => ({ ...current, ...Object.fromEntries(operations.map((operation) => [operation, isAllowed])) }));
		dispatch("allowAssistant", { operations, isAllowed }).then(
			() => setAsked(without),
			(error: unknown) => {
				setAsked(without);
				setRefusal(messageOf(error));
			},
		);
	};
	return (
		<section data-assistant-reach="" className="mx-auto mt-3 w-full max-w-[820px] rounded-card border border-line bg-card pb-1">
			<div className="flex min-h-9 items-center gap-2 px-3 pt-1">
				<Icon name="sparkles" size={13} className="text-muted" />
				<h3 className="m-0 text-row-title font-semibold text-ink">What the assistant may do</h3>
			</div>
			<ul data-can-do="" className="m-0 list-none px-3 pb-2">
				{reach.canDo.map((line) => (
					<li key={line} className="flex items-start gap-2 py-[3px] text-ui text-ink">
						<Icon name="check" size={13} className="mt-[3px] shrink-0 text-muted" />
						<span className="min-w-0">{line}</span>
					</li>
				))}
			</ul>
			<div className="px-3"><Refusal text={refusal} /></div>
			{reach.groups.map((group) => <ReachGroup key={group.id} group={group} asked={asked} flip={flip} />)}
		</section>
	);
}
