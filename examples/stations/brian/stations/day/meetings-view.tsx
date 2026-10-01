import { useState } from "react";
import { Icon, IconButton, Refusal } from "tend/kit";

import { messageOf } from "./lib/errors";
import type { DrawnAutomaticMeeting, DrawnMeetings } from "./presentation";

type Dispatch = (action: string, input: object) => Promise<object>;

/** The meetings Day reads by itself (DAY-04): each recurring meeting Brian said Always to, with Ask first to take it back. Nothing set, nothing drawn. */
export function AutomaticMeetings({ meetings, dispatch }: { readonly meetings: DrawnMeetings; readonly dispatch: Dispatch }) {
	const [busy, setBusy] = useState("");
	const [refusal, setRefusal] = useState("");
	if (meetings.automatic.length === 0) return null;
	const press = (meeting: DrawnAutomaticMeeting) => {
		setBusy(meeting.series);
		setRefusal("");
		dispatch(meeting.press.action, { id: meeting.series }).then(
			() => setBusy(""),
			(error: unknown) => {
				setBusy("");
				setRefusal(messageOf(error));
			},
		);
	};
	return (
		<section data-automatic-meetings="" className="mx-auto mt-3 w-full max-w-[820px] rounded-card border border-line bg-card px-3 py-2">
			<div className="flex items-center gap-2">
				<Icon name="refresh" size={13} className="text-muted" />
				<span className="text-pane-title font-semibold text-ink">Meetings read automatically</span>
			</div>
			<p className="m-0 mt-1 text-note text-muted">Each one's transcript is read when it ends, its action points proposed in Needs you. Ask first to be asked again.</p>
			<Refusal text={refusal} />
			{meetings.automatic.map((meeting) => (
				<div key={meeting.series} data-automatic-meeting={meeting.series} className="flex items-center justify-between gap-3 py-1">
					<span className="min-w-0 truncate text-ui text-ink">{meeting.title}</span>
					<IconButton name={meeting.press.icon} label={meeting.press.label} size={13} box={24} busy={busy === meeting.series} onClick={() => press(meeting)} />
				</div>
			))}
		</section>
	);
}
