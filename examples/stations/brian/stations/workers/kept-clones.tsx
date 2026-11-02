import { useEffect, useState } from "react";

import { Banner, Chip, Plate, Press, sessionKey, type RegionStage } from "tend/kit";

import type { KeptClone, KeptClones } from "./lib/kept-clones";
import { messageOf } from "./lib/errors";
import type { KeptCloneFacts } from "./lib/worker-projection";

const countOf = (count: number): string => (count === 1 ? "1 commit" : `${count} commits`);

const commitsLine = (count: number | null): string => (count === null ? "commits unread" : `${countOf(count)} on no remote`);

const deleteQuestion = (count: number | null): string =>
	count === null || count === 0 ? "Delete this clone, its local work included?" : `Delete this clone, ${countOf(count)} included?`;

function KeptLine({ clone, canOpen, onOpen, onDelete }: { readonly clone: KeptClone; readonly canOpen: boolean; readonly onOpen: () => void; readonly onDelete: () => void }) {
	const [asking, setAsking] = useState(false);
	return (
		<article aria-label={clone.ticket ?? clone.slot} className="flex flex-col gap-1 border-b border-line px-4 py-2 text-meta">
			<div className="flex flex-wrap items-center gap-2">
				{clone.ticket === null ? null : <Chip>{clone.ticket}</Chip>}
				{clone.branch === null ? null : <span className="font-mono text-ink">{clone.branch}</span>}
				<span className="text-muted">{commitsLine(clone.commitsOnNoRemote)}</span>
				<span className="flex-1" />
				{canOpen ? <Press kind="ghost" size="sm" onClick={onOpen}>Open</Press> : null}
				{clone.sessionId === null ? null : <Press kind="ghost" size="sm" onClick={() => setAsking(true)}>Delete</Press>}
			</div>
			<span className="text-muted">{clone.reason}</span>
			{asking ? (
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-ink">{deleteQuestion(clone.commitsOnNoRemote)}</span>
					<Press kind="ghost" size="sm" onClick={onDelete}>Delete clone</Press>
					<Press kind="quiet" size="sm" onClick={() => setAsking(false)}>Keep it</Press>
				</div>
			) : null}
		</article>
	);
}

/** Archived Workers whose clone holds work Tend would not throw away. It reads only when opened, and only a press deletes. */
export function KeptClonesPlate({ kept, sessionIds, dispatch, stage }: {
	readonly kept: KeptCloneFacts;
	readonly sessionIds: ReadonlySet<string>;
	readonly dispatch: (action: string, input: object) => Promise<unknown>;
	readonly stage: Pick<RegionStage, "open">;
}) {
	const [open, setOpen] = useState(false);
	const [read, setRead] = useState<KeptClones | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	const asked = kept.slots.join(",");
	useEffect(() => {
		if (!open || asked === "") return;
		let isCurrent = true;
		dispatch("keptClones", {}).then(
			(answer) => { if (isCurrent) { setRead(answer as KeptClones); setRefusal(null); } },
			(error: unknown) => { if (isCurrent) setRefusal(messageOf(error)); },
		);
		return () => { isCurrent = false; };
	}, [open, asked, dispatch]);
	if (kept.slots.length === 0) return null;
	const remove = (clone: KeptClone): void => {
		void dispatch("delete", { workerId: clone.slot, confirmed: true }).then(
			() => { setRefusal(null); setRead((held) => (held === null ? held : { ...held, clones: held.clones.filter((each) => each.slot !== clone.slot) })); },
			(error: unknown) => setRefusal(messageOf(error)),
		);
	};
	return (
		<section aria-label="Kept clones" className="flex flex-col">
			<Plate label="Kept clones" count={kept.lines} open={open} onToggle={() => setOpen((held) => !held)} />
			{!open ? null : (
				<>
					{refusal === null ? null : <Banner tone="lost">{refusal}</Banner>}
					{(read?.clones ?? []).map((clone) => (
						<KeptLine
							key={clone.slot}
							clone={clone}
							canOpen={clone.sessionId !== null && sessionIds.has(clone.sessionId)}
							onOpen={() => stage.open(sessionKey(clone.sessionId!))}
							onDelete={() => remove(clone)}
						/>
					))}
					{read === null || read.ignoredOnly === 0 ? null : <span className="px-4 py-2 text-meta text-muted">{read.ignoredOnly} more kept for ignored files only</span>}
				</>
			)}
		</section>
	);
}
