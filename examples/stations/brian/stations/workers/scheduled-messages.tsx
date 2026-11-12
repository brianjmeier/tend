import { useRef, useState } from "react";

import { Banner, Chip, Plate, Press } from "tend/kit";

import { messageOf } from "./lib/errors";
import type { LastCheck, ScheduledSend } from "./lib/scheduled-sends";

const INPUT = "min-w-0 rounded-press border border-line-strong bg-card px-2 py-1 text-ui text-ink outline-none";

const whenOf = (at: string): string => new Date(at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

const checkLine = (last: LastCheck): string =>
	`Last check: ${[...last.passed.map((pr) => `#${String(pr)} passed`), ...last.failed.map((result) => `#${String(result.pr)} failed ${result.failed.join(", ")}`)].join("; ")}`;

function SendLine({ send, onEdit, onCancel }: { readonly send: ScheduledSend; readonly onEdit: (change: { intent: string; at: string }) => Promise<boolean>; readonly onCancel: () => void }) {
	const [editing, setEditing] = useState(false);
	const intent = useRef<HTMLTextAreaElement>(null);
	const at = useRef<HTMLInputElement>(null);
	const save = (): void => {
		void onEdit({ intent: intent.current?.value ?? send.intent, at: at.current?.value ?? send.at }).then((saved) => { if (saved) setEditing(false); });
	};
	return (
		<article aria-label={send.topic} className="flex flex-col gap-1 border-b border-line px-4 py-2 text-meta">
			<div className="flex flex-wrap items-center gap-2">
				<span className="font-mono text-ink">{send.channel}</span>
				<span className="text-muted">{whenOf(send.at)}</span>
				{send.state === "composing" ? <Chip>composing</Chip> : null}
				<span className="text-muted">by {send.createdBy.callsign}</span>
				<span className="flex-1" />
				{send.state === "scheduled" ? <Press kind="ghost" size="sm" onClick={() => setEditing(true)}>Edit</Press> : null}
				<Press kind="ghost" size="sm" onClick={onCancel}>Cancel</Press>
			</div>
			<span className="text-ink">{send.intent}</span>
			{send.lastCheck === null ? null : <span className="text-muted">{checkLine(send.lastCheck)}</span>}
			{!editing ? null : (
				<div className="flex flex-col gap-1">
					<textarea ref={intent} aria-label="What it should say" rows={2} className={INPUT} defaultValue={send.intent} />
					<input ref={at} aria-label="When" className={INPUT} defaultValue={send.at} />
					<div className="flex items-center gap-2">
						<Press kind="ghost" size="sm" onClick={save}>Save</Press>
						<Press kind="quiet" size="sm" onClick={() => setEditing(false)}>Keep it</Press>
					</div>
				</div>
			)}
		</article>
	);
}

/** The Slack messages Tend will send later, from every station's sessions, as Workers draws them; edited and cancelled here. */
export function ScheduledMessagesPlate({ sends, dispatch }: { readonly sends: readonly ScheduledSend[]; readonly dispatch: (action: string, input: object) => Promise<unknown> }) {
	const [open, setOpen] = useState(true);
	const [refusal, setRefusal] = useState<string | null>(null);
	if (sends.length === 0) return null;
	const edit = (send: ScheduledSend, change: { intent: string; at: string }): Promise<boolean> => {
		const input = { id: send.id, ...(change.intent === send.intent ? {} : { intent: change.intent }), ...(change.at === send.at ? {} : { at: change.at }) };
		return dispatch("editScheduledSend", input).then(
			() => { setRefusal(null); return true; },
			(error: unknown) => { setRefusal(messageOf(error)); return false; },
		);
	};
	const cancel = (send: ScheduledSend): void => {
		void dispatch("cancelScheduledSend", { id: send.id }).then(
			() => setRefusal(null),
			(error: unknown) => setRefusal(messageOf(error)),
		);
	};
	return (
		<section aria-label="Scheduled messages" className="flex flex-col">
			<Plate label="Scheduled messages" count={sends.length} open={open} onToggle={() => setOpen((held) => !held)} />
			{!open ? null : (
				<>
					{refusal === null ? null : <Banner tone="lost">{refusal}</Banner>}
					{sends.map((send) => <SendLine key={send.id} send={send} onEdit={(change) => edit(send, change)} onCancel={() => cancel(send)} />)}
				</>
			)}
		</section>
	);
}
