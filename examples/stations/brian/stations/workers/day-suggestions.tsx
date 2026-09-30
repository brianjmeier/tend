import { useState } from "react";
import { IconButton, Plate, Row, type IconName, type RegionProps } from "tend/kit";

import type { WorkerCard, WorkerRegion, WorkerSummary } from "./controller";
import { messageOf } from "./lib/errors";
import type { TidyKind } from "./lib/tidy-requests";
import { workerTitle } from "./lib/worker-identity";
import type { DaySuggestion } from "./tidy-proposals";

type Dispatch = RegionProps<WorkerRegion, WorkerCard>["dispatch"];

/** Each kind's press and what it costs, said plainly on the row. "stop" is
 *  Workers' Clean up: the session ends and its clone goes, local work too. */
const KIND: Record<TidyKind, { headline: string; icon: IconName; isDestructive: boolean; consequence: string }> = {
	stop: { headline: "Clean up", icon: "trash", isDestructive: true, consequence: "Ends its session and deletes its clone, local work included." },
	archive: { headline: "Archive", icon: "archive", isDestructive: false, consequence: "Archives it; a clone with local work is kept." },
	deleteClone: { headline: "Delete clone", icon: "trash", isDestructive: true, consequence: "Deletes its clone, local edits and unpushed commits included." },
};

/**
 * Day's tidy proposals (Q9, 2026-09-30): one row each — the Worker, what Day
 * proposes and why, and what it costs — with the press that does it and the
 * one that lets it go. Nothing here acts until Brian presses on its row.
 */
export function DaySuggestions({ suggestions, workers, sessions, dispatch, onRefusal }: {
	readonly suggestions: readonly DaySuggestion[];
	readonly workers: readonly WorkerSummary[];
	readonly sessions: ReadonlyMap<string, { readonly displayName: string }>;
	readonly dispatch: Dispatch;
	readonly onRefusal: (message: string) => void;
}) {
	const [open, setOpen] = useState(true);
	const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
	if (suggestions.length === 0) return null;
	const nameOf = (slot: string): string => {
		const worker = workers.find((candidate) => candidate.slot === slot);
		return worker === undefined ? slot : workerTitle(worker, sessions);
	};
	const press = (action: "confirmTidy" | "dismissTidy", id: string) => {
		setBusy((held) => new Set([...held, id]));
		void dispatch(action, { id })
			.catch((error: unknown) => onRefusal(messageOf(error)))
			.finally(() => setBusy((held) => new Set([...held].filter((each) => each !== id))));
	};
	return (
		<div className="px-2 pb-2" aria-label="Day suggests">
			<Plate label="Day suggests" count={suggestions.length} open={open} onToggle={() => setOpen((held) => !held)} />
			{open
				? suggestions.map((suggestion) => {
						const kind = KIND[suggestion.kind];
						const isBusy = busy.has(suggestion.id);
						return (
							<div key={suggestion.id} data-suggestion={suggestion.id} className="[&_[aria-label=Rename]]:hidden [&_[aria-label='Open_beside']]:hidden [&_[aria-label=More]]:hidden">
								<Row
									name={nameOf(suggestion.slot)}
									subtitle={kind.consequence}
									state="resting"
									word={kind.headline}
									age=""
									hand={suggestion.reason}
									handTitle={`Day: ${suggestion.reason}`}
									lead={
										<span className="flex items-center gap-1">
											<IconButton name={kind.icon} label={kind.headline} tone={kind.isDestructive ? "danger" : "muted"} size={13} box={24} busy={isBusy} disabled={isBusy} onClick={() => press("confirmTidy", suggestion.id)} />
											<IconButton name="x" label="Dismiss" size={13} box={24} disabled={isBusy} onClick={() => press("dismissTidy", suggestion.id)} />
										</span>
									}
								/>
							</div>
						);
					})
				: null}
		</div>
	);
}
