import { useState } from "react";
import { IconButton, Plate, Row, type IconName, type RegionProps } from "tend/kit";

import type { WorkerCard, WorkerRegion, WorkerSummary } from "./controller";
import { messageOf } from "./lib/errors";
import type { ConfirmedKind } from "./lib/tidy-requests";
import { workerTitle } from "./lib/worker-identity";
import type { DaySuggestion } from "./tidy-proposals";

type Dispatch = RegionProps<WorkerRegion, WorkerCard>["dispatch"];

/** Each kind's press and what it costs, said plainly on the row. */
const KIND: Record<ConfirmedKind, { headline: string; icon: IconName; tone: "danger" | "muted"; consequence: string }> = {
	fresh: { headline: "Fresh session", icon: "refresh", tone: "muted", consequence: "A new session with a blank conversation in the same checkout and folder; it reads the goal itself. This one is archived, its clone kept." },
	archive: { headline: "Archive", icon: "archive", tone: "muted", consequence: "Archives it; a clone with local work is kept." },
	deleteClone: { headline: "Delete clone", icon: "trash", tone: "danger", consequence: "Deletes its clone, local edits and unpushed commits included." },
};

/**
 * Day's confirmed tidy proposals (rulings 9, 10 — 2026-09-30): one row each — the Worker, what Day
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
											<IconButton name={kind.icon} label={kind.headline} tone={kind.tone} size={13} box={24} busy={isBusy} disabled={isBusy} onClick={() => press("confirmTidy", suggestion.id)} />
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
