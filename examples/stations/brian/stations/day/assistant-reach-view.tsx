import { useState } from "react";
import { Icon, Refusal, Switch } from "tend/kit";

import type { DrawnReach, DrawnReachAction } from "./assistant-reach";
import { messageOf } from "./lib/errors";

type Dispatch = (action: string, input: object) => Promise<object>;

/** What the assistant may do (DAY-05): every station's agent-callable action under its station, each a switch — on, the assistant calls it under Day's reviewed grant; off, it can only propose it for Brian's Take. A switch with a reason stands where it is, the reason in its tooltip. */
export function AssistantReachPicker({ reach, dispatch }: { readonly reach: DrawnReach; readonly dispatch: Dispatch }) {
	const [busy, setBusy] = useState("");
	const [refusal, setRefusal] = useState("");
	const flip = (action: DrawnReachAction) => (isAllowed: boolean) => {
		setBusy(action.operation);
		setRefusal("");
		dispatch("allowAssistant", { operation: action.operation, isAllowed }).then(
			() => setBusy(""),
			(error: unknown) => {
				setBusy("");
				setRefusal(messageOf(error));
			},
		);
	};
	return (
		<section data-assistant-reach="" className="mx-auto mt-3 w-full max-w-[820px] rounded-card border border-line bg-card px-3 py-2">
			<div className="flex items-center gap-2">
				<Icon name="sparkles" size={13} className="text-muted" />
				<span className="text-pane-title font-semibold text-ink">What the assistant may do</span>
			</div>
			<p className="m-0 mt-1 text-note text-muted">On: the assistant calls it directly, each call reviewed by Day. Off: it proposes it in Needs you, and your Take runs it as your own press.</p>
			<Refusal text={refusal} />
			{reach.stations.map((station) => (
				<div key={station.station} data-reach-station={station.station} className="mt-2">
					<div data-eyebrow="" className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">{station.title}</div>
					{station.actions.map((action) => (
						<div key={action.operation} data-reach-action={action.operation} className="flex items-center justify-between gap-3 py-1" title={action.reason ?? action.unoffered ?? action.description}>
							<span className="min-w-0 truncate text-ui text-ink">{action.title}</span>
							{action.unoffered === undefined
								? <Switch label="" on={action.isAllowed} busy={busy === action.operation} title={`${station.title} · ${action.title}`} {...(action.reason === undefined ? { onFlip: flip(action) } : {})} />
								: <span data-unoffered="" className="shrink-0 text-note text-muted">{action.unoffered}</span>}
						</div>
					))}
				</div>
			))}
		</section>
	);
}
