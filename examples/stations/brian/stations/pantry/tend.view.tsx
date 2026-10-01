import { useState } from "react";
import { Banner, Chip, EmptyState, Plate, Press, type RegionProps, Tip } from "tend/kit";

import { NOT_YET_DRAWN, stateTone, type DrawnInstance, type PantryDraw } from "./view";

export { present } from "./presentation";

const short = (id: string): string => id.slice(0, 8);

/** One row per database: its state, its schema, who holds it; strays below with Stop. */
export default function PantryView({ draw, dispatch }: RegionProps<PantryDraw>) {
	const [busy, setBusy] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const press = async (name: "stopStray" | "releaseLease", input: Record<string, string>, key: string) => {
		setBusy(key);
		setFailure(null);
		try {
			await dispatch(name, input);
		} catch (refused) {
			setFailure(refused instanceof Error ? refused.message : String(refused));
		} finally {
			setBusy(null);
		}
	};
	const { instances, queue, strays, events, max, strayError } = draw ?? NOT_YET_DRAWN;
	const running = instances.filter((instance) => instance.state === "starting" || instance.state === "ready").length;
	const row = (instance: DrawnInstance) => (
		<div key={instance.id} className="flex flex-col gap-1 px-2 py-1">
			<div className="flex items-center gap-2">
				<Chip mono>{instance.id}</Chip>
				<Chip tone={stateTone(instance.state)}>{instance.state}</Chip>
				<Chip>{instance.mode}</Chip>
				<Tip text={`schema ${instance.digest}`}><Chip mono>{instance.digest.slice(0, 7)}</Chip></Tip>
				{instance.apiUrl === undefined ? null : <span className="text-muted text-note truncate">{instance.apiUrl}</span>}
				{instance.error === undefined ? null : <Tip text={instance.error}><span className="text-red text-note truncate">{instance.error}</span></Tip>}
			</div>
			{instance.leases.map((lease) => (
				<div key={lease.id} className="flex items-center gap-2 pl-4 text-note">
					<Tip text={`${lease.station} · ${lease.holder}`}><Chip mono>{short(lease.holder)}</Chip></Tip>
					<span className="text-muted">since {lease.since.slice(11, 16)}{lease.configured ? "" : " · configuring"}</span>
					<span className="flex-1" />
					<Press kind="quiet" size="sm" icon="x" disabled={busy !== null} onClick={() => { void press("releaseLease", { lease: lease.id }, lease.id); }}>
						{busy === lease.id ? "Working…" : "Release"}
					</Press>
				</div>
			))}
		</div>
	);
	return (
		<div className="px-2 pb-2 flex flex-col gap-2">
			{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
			{instances.length === 0 ? (
				<EmptyState icon="package">No databases — a Worker's `database` call starts one</EmptyState>
			) : (
				<div>
					<Plate label={`Databases · ${running} of ${max} running`} count={instances.length} />
					{instances.map(row)}
				</div>
			)}
			{queue.length === 0 ? null : (
				<div>
					<Plate label="Waiting for a database" count={queue.length} />
					{queue.map((waiting) => (
						<div key={waiting.request} className="flex items-center gap-2 px-2 py-1 text-note">
							<Chip mono>{short(waiting.holder)}</Chip>
							<Chip>{waiting.mode}</Chip>
							<span className="text-muted">since {waiting.since.slice(11, 16)}</span>
						</div>
					))}
				</div>
			)}
			{strayError === undefined ? null : <Banner tone="warn">{strayError}</Banner>}
			{strays.length === 0 ? null : (
				<div>
					<Plate label="Stacks Pantry did not start" count={strays.length} />
					{strays.map((stray) => (
						<div key={stray.project} className="flex items-center gap-2 px-2 py-1">
							<Chip mono>{stray.project}</Chip>
							<span className="text-muted text-note">{stray.running} of {stray.containers} containers running</span>
							<span className="flex-1" />
							<Press kind="quiet" size="sm" icon="square" disabled={busy !== null || stray.running === 0} onClick={() => { void press("stopStray", { project: stray.project }, stray.project); }}>
								{busy === stray.project ? "Working…" : "Stop"}
							</Press>
						</div>
					))}
				</div>
			)}
			{events.length === 0 ? null : (
				<div>
					<Plate label="Lately" count={events.length} />
					{events.slice(0, 8).map((event) => (
						<div key={`${event.at}-${event.text}`} className="flex items-center gap-2 px-2 py-1 text-note">
							<span className="text-muted">{event.at.slice(11, 16)}</span>
							<Tip text={event.text}><span className="truncate">{event.text}</span></Tip>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
