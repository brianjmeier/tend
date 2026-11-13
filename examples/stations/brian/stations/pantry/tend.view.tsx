import { useMemo, useState, type ReactNode } from "react";
import { ageOf, Banner, controlKey, type DotState, EmptyState, Plate, Press, type Projection, type RegionProps, StateDot, Tip, useIntents, useNow } from "tend/kit";

import { gigabytes, heldWords, NOT_YET_DRAWN, unusedWords, WAITING_WORDS, type DrawnInstance, type DrawnLease, type DrawnSchema, type PantryDraw, type Stray } from "./view";
import { countWord } from "./lib/text";

export { present } from "./presentation";


type LeaseRow = DrawnLease & { readonly isReleasing: boolean };
type StrayRow = Stray & { readonly isStopping: boolean };

const releasing = (input: object): Projection<LeaseRow> => ({
	subject: (input as { lease: string }).lease,
	project: (row) => ({ ...row, isReleasing: true }),
	isSettled: (row) => row === undefined,
});

const keeping = (input: object): Projection<LeaseRow> => ({
	subject: (input as { lease: string }).lease,
	project: (row) => ({ ...row, kept: true }),
	isSettled: (row) => row === undefined || row.kept,
});

const stopping = (input: object): Projection<StrayRow> => ({
	subject: (input as { project: string }).project,
	project: (row) => ({ ...row, isStopping: true }),
	isSettled: (row) => row === undefined || row.running === 0,
});

const DOT: Record<DrawnInstance["state"], DotState> = { preparing: "working", starting: "working", ready: "settled", stopped: "idle", failed: "broken", removing: "stopping" };
const UNHELD: Record<DrawnInstance["state"], string> = { preparing: "Preparing", starting: "Starting", ready: "Ready", stopped: "Stopped", failed: "Failed", removing: "Removing" };
const SCHEMA_DOT: Record<DrawnSchema["state"], DotState> = { building: "working", ready: "settled", failed: "broken", removing: "stopping" };
const SCHEMA_WORD: Record<DrawnSchema["state"], string> = { building: "preparing", ready: "prepared", failed: "failed to prepare", removing: "removing" };

const capitalized = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const leaseWord = (lease: LeaseRow, instance: DrawnInstance): string => {
	if (lease.isReleasing) return "releasing";
	if (lease.paused && lease.kept) return "paused · kept";
	if (lease.paused) return "paused";
	if (instance.waitingForMemory === true) return heldWords(instance);
	if (instance.state === "starting") return "starting";
	if (instance.state === "stopped") return "stopped";
	return lease.configured ? instance.mode : "configuring";
};

const LINE = "grid grid-cols-[14px_minmax(0,1fr)_32px_auto] items-center gap-x-[10px] min-h-8 px-2 rounded-row hover:bg-hover";

function Line({ dot, main, age, action }: { dot: DotState | null; main: ReactNode; age: string; action?: ReactNode }) {
	return (
		<div className={LINE}>
			<span className="flex justify-center">{dot === null ? null : <StateDot state={dot} />}</span>
			<span className="flex min-w-0 items-center gap-2 text-note">{main}</span>
			<span className="text-right text-meta text-faint tabular-nums">{age}</span>
			<span className="flex justify-end gap-1">{action}</span>
		</div>
	);
}

function Quiet({ children }: { children: ReactNode }) {
	return <span className="text-muted shrink-0 whitespace-nowrap">{children}</span>;
}

function Address({ address }: { address: string | undefined }) {
	return address === undefined ? null : <span className="font-mono text-meta text-faint shrink-0 whitespace-nowrap">{address}</span>;
}

export default function PantryView({ draw, dispatch, stage }: RegionProps<PantryDraw>) {
	const now = useNow();
	const drawn = draw ?? NOT_YET_DRAWN;
	const [stoppedOpen, setStoppedOpen] = useState(false);
	const [latelyOpen, setLatelyOpen] = useState(true);
	const leaseRows = useMemo(() => drawn.instances.flatMap((instance) => instance.leases.map((lease) => ({ ...lease, isReleasing: false }))), [drawn.instances]);
	const strayRows = useMemo(() => drawn.strays.map((stray) => ({ ...stray, isStopping: false })), [drawn.strays]);
	const leases = useIntents({ identity: "pantry:leases", rows: leaseRows, keyOf: (row) => row.id, dispatch, projectionOf: (action, input) => (action === "keepLease" ? keeping(input) : releasing(input)) });
	const strays = useIntents({ identity: "pantry:strays", rows: strayRows, keyOf: (row) => row.project, dispatch, projectionOf: (_action, input) => stopping(input) });
	const leaseOf = (id: string): LeaseRow | undefined => leases.rows.find((row) => row.id === id);
	const failure = [...leaseRows.flatMap((row) => [leases.controls.state(controlKey("releaseLease", row.id)).failure, leases.controls.state(controlKey("keepLease", row.id)).failure]), ...strayRows.map((row) => strays.controls.state(controlKey("stopStray", row.project)).failure)].find((each) => each !== undefined) ?? null;
	const { figures, schemas, instances, queue, events, strayError, diskError } = drawn;
	const inUse = instances.filter((instance) => instance.leases.length > 0 || (instance.state !== "ready" && instance.state !== "stopped"));
	const kept = instances.filter((instance) => !inUse.includes(instance));
	const runningStrays = strays.rows.filter((stray) => stray.running > 0 || stray.isStopping);
	const stoppedStrays = strays.rows.filter((stray) => !runningStrays.includes(stray));

	const holder = (lease: DrawnLease) => (
		<Tip text={`${lease.station} · ${lease.holder}`}>
			<button type="button" className="min-w-0 flex-1 truncate text-left cursor-pointer border-0 bg-transparent p-0 text-note text-ink hover:underline" onClick={() => stage.openSession?.(lease.holder, "tab")}>
				{lease.name}
			</button>
		</Tip>
	);

	const inUseRows = (instance: DrawnInstance) => {
		const failed = instance.state !== "failed" || instance.error === undefined ? null : (
			<Line key={`${instance.id}-error`} dot={null} age="" main={<span className="text-red truncate">{instance.error}</span>} />
		);
		if (instance.leases.length === 0) {
			return [
				<Line key={instance.id} dot={instance.waitingForMemory === true ? "queued" : DOT[instance.state]} age="" main={<><span className="min-w-0 flex-1 truncate text-muted">{instance.waitingForMemory === true ? capitalized(heldWords(instance)) : UNHELD[instance.state]} {instance.id}</span><Quiet>{instance.mode}</Quiet><Quiet>{instance.needs}</Quiet><Address address={instance.address} /></>} />,
				failed,
			];
		}
		return [
			...instance.leases.map((drawnLease) => {
				const lease = leaseOf(drawnLease.id) ?? { ...drawnLease, isReleasing: false };
				const key = controlKey("releaseLease", lease.id);
				const keepKey = controlKey("keepLease", lease.id);
				const word = leaseWord(lease, instance);
				const unused = instance.state === "ready" ? unusedWords(lease.lastUsedAt, now) : null;
				return (
					<Line
						key={lease.id}
						dot={lease.isReleasing ? "stopping" : instance.waitingForMemory === true ? "queued" : DOT[instance.state]}
						age={ageOf(lease.since, now)}
						main={<>{holder(lease)}<Quiet>{word}</Quiet>{unused === null ? null : <Quiet>{unused}</Quiet>}<Quiet>{instance.needs}</Quiet><Quiet>{gigabytes(instance.bytes)}</Quiet><Address address={instance.address} /></>}
						action={
							<>
								{lease.paused && !lease.kept && !lease.isReleasing ? (
									<Press kind="quiet" size="sm" icon="archive" busy={leases.controls.state(keepKey).busy === true} onClick={() => leases.controls.run(keepKey, "keepLease", { lease: lease.id })}>
										Keep
									</Press>
								) : null}
								<Press kind="quiet" size="sm" icon="x" busy={leases.controls.state(key).busy === true} onClick={() => leases.controls.run(key, "releaseLease", { lease: lease.id })}>
									Release
								</Press>
							</>
						}
					/>
				);
			}),
			failed,
		];
	};

	return (
		<div className="px-2 pb-2 flex flex-col gap-3 max-w-[960px]">
			{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
			{diskError === undefined ? null : <Banner tone="warn">{`Pantry cannot read its machine's free disk: ${diskError}`}</Banner>}
			<div className="flex flex-wrap gap-x-4 gap-y-1 px-2 text-meta text-muted tabular-nums">
				<span>{`Memory asked ${gigabytes(figures.memoryAsked)}`}</span>
				<span>{`Databases ${figures.databases.count} · ${gigabytes(figures.databases.bytes)}`}</span>
				<span>{`Schemas ${figures.schemas.count} · ${gigabytes(figures.schemas.bytes)}`}</span>
				{figures.diskFree === null ? null : <span>{`Disk free ${gigabytes(figures.diskFree)}`}</span>}
			</div>
			{inUse.length === 0 && kept.length === 0 ? <EmptyState icon="package">No databases yet</EmptyState> : null}
			{inUse.length === 0 ? null : (
				<div>
					<Plate label="In use" count={leaseRows.length} />
					{inUse.flatMap(inUseRows)}
				</div>
			)}
			{queue.length === 0 ? null : (
				<div>
					<Plate label="Waiting for a database" count={queue.length} />
					{queue.map((waiting) => (
						<Line key={waiting.request} dot="queued" age={ageOf(waiting.since, now)} main={<><Tip text={waiting.holder}><span className="min-w-0 flex-1 truncate">{waiting.name}</span></Tip><Quiet>{WAITING_WORDS[waiting.waitingFor]}</Quiet><Quiet>{waiting.mode}</Quiet><Quiet>{waiting.needs}</Quiet></>} />
					))}
				</div>
			)}
			{kept.length === 0 ? null : (
				<div>
					<Plate label="Free" count={kept.length} />
					{kept.flatMap((instance) => [
						<Tip key={instance.id} text={`${instance.id} · schema ${instance.digest}`}>
							<div>
								<Line
									dot={DOT[instance.state]}
									age={ageOf(instance.stoppedAt ?? instance.idleSince, now)}
									main={<><span className="min-w-0 flex-1 truncate text-muted">{instance.reclaimed === undefined ? instance.mode : `${instance.mode} · ${instance.reclaimed.name}'s`}</span><Quiet>{instance.needs}</Quiet><Quiet>{instance.state === "stopped" ? "stopped" : "idle"}</Quiet><Quiet>{gigabytes(instance.bytes)}</Quiet><Address address={instance.address} /></>}
								/>
							</div>
						</Tip>,
						instance.reclaimed === undefined ? null : <Line key={`${instance.id}-reclaimed`} dot={null} age="" main={<span className="truncate text-muted">{`Taken back: ${instance.reclaimed.why}.`}</span>} />,
					])}
				</div>
			)}
			{schemas.length === 0 ? null : (
				<div>
					<Plate label="Schemas" count={schemas.length} />
					{schemas.flatMap((schema) => [
						<Tip key={schema.key} text={`schema ${schema.digest}`}>
							<div>
								<Line
									dot={schema.waitingForMemory === true ? "queued" : SCHEMA_DOT[schema.state]}
									age={ageOf(schema.lastUsedAt, now)}
									main={<><span className="font-mono">{schema.key}</span><Quiet>{schema.waitingForMemory === true ? heldWords(schema) : SCHEMA_WORD[schema.state]}</Quiet><Quiet>{countWord(schema.databases, "database")}</Quiet></>}
								/>
							</div>
						</Tip>,
						schema.error === undefined ? null : <Line key={`${schema.key}-error`} dot={null} age="" main={<span className="text-red truncate">{schema.error}</span>} />,
					])}
				</div>
			)}
			{strayError === undefined ? null : <Banner tone="warn">{strayError}</Banner>}
			{runningStrays.length === 0 ? null : (
				<div>
					<Plate label="Other Supabase stacks running" count={runningStrays.length} />
					{runningStrays.map((stray) => {
						const key = controlKey("stopStray", stray.project);
						return (
							<Line
								key={stray.project}
								dot={stray.isStopping ? "stopping" : "settled"}
								age=""
								main={<><span className="font-mono">{stray.project}</span><Quiet>{stray.isStopping ? "stopping" : `${stray.running} of ${stray.containers} containers`}</Quiet></>}
								action={
									<Press kind="quiet" size="sm" icon="square" busy={strays.controls.state(key).busy === true} onClick={() => strays.controls.run(key, "stopStray", { project: stray.project })}>
										Stop
									</Press>
								}
							/>
						);
					})}
				</div>
			)}
			{stoppedStrays.length === 0 ? null : (
				<div>
					<Plate label="Other Supabase stacks stopped" count={stoppedStrays.length} open={stoppedOpen} onToggle={() => setStoppedOpen((open) => !open)} />
					{stoppedOpen ? stoppedStrays.map((stray) => <Line key={stray.project} dot="idle" age="" main={<span className="font-mono text-muted">{stray.project}</span>} />) : null}
				</div>
			)}
			{events.length === 0 ? null : (
				<div>
					<Plate label="Lately" count={events.length} open={latelyOpen} onToggle={() => setLatelyOpen((open) => !open)} />
					{latelyOpen
						? events.map((event) => (
								<div key={`${event.at}-${event.text}`} className="grid grid-cols-[40px_minmax(0,1fr)] items-baseline gap-x-[10px] px-2 py-[3px] text-note">
									<span className="text-meta text-faint tabular-nums">{event.at.slice(11, 16)}</span>
									<Tip text={event.text}><span className="truncate text-muted">{event.text}</span></Tip>
								</div>
							))
						: null}
				</div>
			)}
		</div>
	);
}
