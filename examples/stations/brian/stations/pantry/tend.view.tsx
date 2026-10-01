import { useMemo } from "react";
import { Banner, Chip, controlKey, EmptyState, Plate, Press, type Projection, type RegionProps, Tip, useIntents } from "tend/kit";

import { NOT_YET_DRAWN, stateTone, type DrawnInstance, type DrawnLease, type PantryDraw, type Stray } from "./view";

export { present } from "./presentation";

const short = (id: string): string => id.slice(0, 8);

type LeaseRow = DrawnLease & { readonly isReleasing: boolean };
type StrayRow = Stray & { readonly isStopping: boolean };

/** Release: the lease shows releasing at once, until the daemon draws it gone. */
const releasing = (input: object): Projection<LeaseRow> => ({
	subject: (input as { lease: string }).lease,
	project: (row) => ({ ...row, isReleasing: true }),
	isSettled: (row) => row === undefined,
});

/** Stop: the stray shows stopping at once, until nothing of it runs. */
const stopping = (input: object): Projection<StrayRow> => ({
	subject: (input as { project: string }).project,
	project: (row) => ({ ...row, isStopping: true }),
	isSettled: (row) => row === undefined || row.running === 0,
});

/** One row per database: its state, its schema, who holds it; strays below with Stop. */
export default function PantryView({ draw, dispatch }: RegionProps<PantryDraw>) {
	const drawn = draw ?? NOT_YET_DRAWN;
	const leaseRows = useMemo(() => drawn.instances.flatMap((instance) => instance.leases.map((lease) => ({ ...lease, isReleasing: false }))), [drawn.instances]);
	const strayRows = useMemo(() => drawn.strays.map((stray) => ({ ...stray, isStopping: false })), [drawn.strays]);
	const leases = useIntents({ identity: "pantry:leases", rows: leaseRows, keyOf: (row) => row.id, dispatch, projectionOf: (_action, input) => releasing(input) });
	const strays = useIntents({ identity: "pantry:strays", rows: strayRows, keyOf: (row) => row.project, dispatch, projectionOf: (_action, input) => stopping(input) });
	const leaseOf = (id: string): LeaseRow | undefined => leases.rows.find((row) => row.id === id);
	const failure = [...leaseRows.map((row) => leases.controls.state(controlKey("releaseLease", row.id)).failure), ...strayRows.map((row) => strays.controls.state(controlKey("stopStray", row.project)).failure)].find((each) => each !== undefined) ?? null;
	const { instances, queue, events, max, strayError } = drawn;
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
			{instance.leases.map((drawnLease) => {
				const lease = leaseOf(drawnLease.id) ?? { ...drawnLease, isReleasing: false };
				const key = controlKey("releaseLease", lease.id);
				return (
					<div key={lease.id} className="flex items-center gap-2 pl-4 text-note">
						<Tip text={`${lease.station} · ${lease.holder}`}><Chip mono>{short(lease.holder)}</Chip></Tip>
						<span className="text-muted">since {lease.since.slice(11, 16)}{lease.isReleasing ? " · releasing" : lease.configured ? "" : " · configuring"}</span>
						<span className="flex-1" />
						<Press kind="quiet" size="sm" icon="x" busy={leases.controls.state(key).busy === true} onClick={() => leases.controls.run(key, "releaseLease", { lease: lease.id })}>
							Release
						</Press>
					</div>
				);
			})}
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
			{strays.rows.length === 0 ? null : (
				<div>
					<Plate label="Stacks Pantry did not start" count={strays.rows.length} />
					{strays.rows.map((stray) => {
						const key = controlKey("stopStray", stray.project);
						return (
							<div key={stray.project} className="flex items-center gap-2 px-2 py-1">
								<Chip mono>{stray.project}</Chip>
								<span className="text-muted text-note">{stray.isStopping ? "stopping" : `${stray.running} of ${stray.containers} containers running`}</span>
								<span className="flex-1" />
								<Press kind="quiet" size="sm" icon="square" busy={strays.controls.state(key).busy === true} disabled={stray.running === 0} onClick={() => strays.controls.run(key, "stopStray", { project: stray.project })}>
									Stop
								</Press>
							</div>
						);
					})}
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
