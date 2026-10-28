import { useState } from "react";
import { Confirm, type DotState, Icon, Press, type RegionStage, StateDot } from "tend/kit";

import { messageOf } from "./errors";

type Dispatch = (action: string, input: object) => Promise<unknown>;

type SlotSession = { readonly id: string; readonly alive: boolean; readonly refs?: readonly { readonly kind: string }[]; readonly conversation?: { readonly status?: string } };

export const isLeadSession = (session: SlotSession, ref: string): boolean => session.refs?.some((worn) => worn.kind === ref) ?? false;

export const sessionIdOf = (answer: unknown): string | null => {
	const sessionId = (answer as { sessionId?: unknown } | null)?.sessionId;
	return typeof sessionId === "string" ? sessionId : null;
};

const standingOf = (lead: SlotSession | undefined): { readonly dot: DotState; readonly word: string } => {
	if (lead === undefined) return { dot: "idle", word: "not started" };
	if (!lead.alive) return { dot: "resting", word: "resting" };
	return lead.conversation?.status === "running" ? { dot: "working", word: "working" } : { dot: "settled", word: "ready" };
};

export function LeadSlot({ dispatch, stage, sessions, refKind, label }: {
	readonly dispatch: Dispatch;
	readonly stage: RegionStage;
	readonly sessions: readonly SlotSession[];
	readonly refKind: string;
	readonly label: string;
}) {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);
	const lead = sessions.find((session) => isLeadSession(session, refKind));
	const standing = standingOf(lead);
	const run = async (action: "lead" | "resetLead") => {
		setBusy(true);
		setFailure(null);
		try {
			const sessionId = sessionIdOf(await dispatch(action, {}));
			if (sessionId !== null) stage.openSession?.(sessionId, "beside");
		} catch (error) {
			setFailure(messageOf(error));
		} finally {
			setBusy(false);
		}
	};
	return (
		<section data-lead-slot="" aria-label={label} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-[6px] text-note">
			<Icon name="sparkles" size={14} />
			<span className="font-medium text-ink">{label}</span>
			<StateDot state={standing.dot} />
			<span className="text-muted">{standing.word}</span>
			<span className="flex-1" />
			{failure === null ? null : <span role="alert" className="text-red">{failure}</span>}
			<Press kind="quiet" size="sm" icon={lead === undefined ? "sparkles" : "split"} busy={busy} onClick={() => void run("lead")}>
				{lead === undefined ? "Start" : "Open"}
			</Press>
			{lead === undefined ? null : (
				<Press kind="ghost" size="sm" icon="refresh" onClick={() => setConfirming(true)}>
					Reset
				</Press>
			)}
			{confirming ? (
				<Confirm title={`Start the ${label} afresh?`} verb="Start afresh" onConfirm={() => { setConfirming(false); void run("resetLead"); }} onCancel={() => setConfirming(false)}>
					The conversation standing is archived, and a new one opens in the same clone with nothing said yet.
				</Confirm>
			) : null}
		</section>
	);
}
