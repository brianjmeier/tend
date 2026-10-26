import { useState } from "react";
import { Banner, Chip, controlKey, cx, EmptyState, MenuButton, type MenuItem, Plate, Press, RegionActions, type RegionProps, StateDot, Switch, useControls, useNow } from "tend/kit";

import { PHASE_DOT, STATION_PHASE, sweepLineOf, watcherFactsOf, watcherLineOf } from "./presentation";
import type { DrawnAgents, DrawnCase, DrawnClones, DrawnPick, DrawnStation, DrawnWatcher, Tier, UpkeepDraw } from "./view";

type Stage = RegionProps["stage"];

const useOpening = (dispatch: RegionProps["dispatch"], stage: Stage, action: string, input: object) => {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const press = () => {
		if (busy) return;
		setBusy(true);
		setFailure(null);
		void dispatch(action, input).then(
			(answer) => {
				setBusy(false);
				stage.openSession?.((answer as { session: string }).session, "replace");
			},
			(reason: unknown) => {
				setBusy(false);
				setFailure(reason instanceof Error ? reason.message : "Upkeep refused, and did not say why.");
			},
		);
	};
	return { busy, failure, press };
};

function ReportPress({ dispatch, stage, kind }: { readonly dispatch: RegionProps["dispatch"]; readonly stage: Stage; readonly kind: "quiet" | "primary" }) {
	const { busy, failure, press } = useOpening(dispatch, stage, "report", {});
	return (
		<Press kind={kind} size="sm" icon="send" busy={busy} {...(failure === null ? {} : { title: failure })} onClick={press}>
			Report a problem
		</Press>
	);
}

const pickOf = (pick: DrawnPick) => {
	const at = pick.id.indexOf(":");
	return { program: pick.id.slice(0, at), model: pick.id.slice(at + 1) };
};

const choicesOf = (offered: readonly DrawnPick[], current: string | null, choose: (pick: DrawnPick) => void): MenuItem[] =>
	offered.map((pick) => ({ label: pick.label, ...(pick.id === current ? { fact: "in use" } : {}), onSelect: () => choose(pick) }));

function UplifterModels({ agents, dispatch }: { readonly agents: DrawnAgents; readonly dispatch: RegionProps["dispatch"] }) {
	const controls = useControls(dispatch);
	const [first, second] = agents.uplifters;
	const set = (ladder: readonly DrawnPick[]) => controls.run("uplifters", "uplifters", { ladder: ladder.map(pickOf) });
	const thenItems: MenuItem[] = [
		{ label: "Nothing else", ...(second === undefined ? { fact: "in use" } : {}), onSelect: () => set([first!]) },
		...choicesOf(agents.offered.filter((pick) => pick.id !== first?.id), second?.id ?? null, (pick) => set([first!, pick])),
	];
	return (
		<span className="flex items-center gap-1" data-uplifter-models="">
			<span className="text-meta text-muted">Keeper and builders run on</span>
			<MenuButton label="Uplifters' first model" icon="brain" press={{ word: first?.label ?? "no model", kind: "quiet", size: "sm" }} disabled={agents.offered.length === 0} width={300}
				items={choicesOf(agents.offered, first?.id ?? null, (pick) => set(second === undefined || second.id === pick.id ? [pick] : [pick, second]))} />
			<span className="text-meta text-muted">then</span>
			<MenuButton label="Uplifters' fallback model" icon="brain" press={{ word: second?.label ?? "nothing else", kind: "quiet", size: "sm" }} disabled={agents.offered.length === 0} width={300} items={thenItems} />
		</span>
	);
}

function WatcherStrip({ watcher, agents, dispatch }: { readonly watcher: DrawnWatcher; readonly agents: DrawnAgents; readonly dispatch: RegionProps["dispatch"] }) {
	const controls = useControls(dispatch);
	const now = useNow();
	const [open, setOpen] = useState(false);
	const flipping = controls.state("watch");
	const facts = watcherFactsOf(watcher, now);
	return (
		<section aria-label="Log watcher" data-watcher={watcher.on ? "on" : "off"} className="border-b border-line">
			<div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
				<StateDot state={watcher.on ? "working" : "idle"} />
				<span className="text-row-title text-ink">Log watcher</span>
				<span className="min-w-0 text-meta text-muted">{watcherLineOf(watcher)}</span>
				{!watcher.on ? null : (
					<MenuButton label="Log watcher model" icon="brain" press={{ word: agents.watcher.label, kind: "quiet", size: "sm" }} disabled={agents.offered.length === 0} width={300}
						items={choicesOf(agents.offered, agents.watcher.id, (pick) => controls.run("watcherModel", "watcherModel", { pick: pickOf(pick) }))} />
				)}
				{facts === "" ? null : <span className="min-w-0 font-mono text-fact text-muted">{facts}</span>}
				<span className="ml-auto flex items-center gap-2">
					<Switch label={watcher.on ? "On" : "Off"} title="Log watcher on" on={watcher.on} busy={flipping.busy === true} onFlip={(on) => controls.run("watch", "watch", { on })} />
					<Press kind="quiet" size="sm" icon="eye" disabled={watcher.groups.length === 0} onClick={() => setOpen(!open)}>
						{open ? "Hide what it saw" : "What it saw"}
					</Press>
				</span>
			</div>
			{flipping.failure === undefined ? null : <Banner tone="lost" onRetry={() => controls.run("watch", "watch", { on: !watcher.on })}>{flipping.failure}</Banner>}
			{!open ? null : (
				<ul aria-label="What the watcher saw" className="m-0 grid list-none gap-1 px-3 pb-3 pt-0">
					{watcher.groups.map((group) => (
						<li key={group.key} className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-baseline gap-2 text-meta">
							<Chip>{group.kind}</Chip>
							<span className="font-mono text-fact text-muted">{group.machine} · ×{group.count}</span>
							<span className="min-w-0 truncate text-ink">{group.message}</span>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

function CaseRow({ drawn, stage }: { readonly drawn: DrawnCase; readonly stage: Stage }) {
	const open = drawn.session === null || stage.openSession === undefined ? null : () => stage.openSession!(drawn.session!, "replace");
	return (
		<button
			type="button"
			data-report={drawn.id}
			data-phase={drawn.phase}
			disabled={open === null}
			className={cx("grid min-h-[44px] w-full cursor-pointer appearance-none items-center gap-3 border-0 border-b border-solid border-line bg-transparent px-3 py-1.5 text-left [grid-template-columns:auto_minmax(0,1fr)_auto] hover:bg-hover focus-visible:outline-accent", open === null && "cursor-default")}
			onClick={() => open?.()}
		>
			<StateDot state={PHASE_DOT[drawn.phase]} />
			<span className="flex min-w-0 flex-col">
				<span className="truncate text-row-title text-ink">{drawn.title}</span>
				<span className="truncate text-meta text-muted">{drawn.id} · {drawn.question ?? drawn.meta}</span>
			</span>
			<span className="flex items-center gap-2">
				<Chip>{drawn.source}</Chip>
				<span className="font-mono text-fact text-muted">×{drawn.count}</span>
			</span>
		</button>
	);
}

function KeeperPress({ dispatch, stage }: { readonly dispatch: RegionProps["dispatch"]; readonly stage: Stage }) {
	const { busy, failure, press } = useOpening(dispatch, stage, "keeper", {});
	return (
		<Press kind="quiet" size="sm" icon="users" busy={busy} {...(failure === null ? {} : { title: failure })} onClick={press}>
			Open the keeper
		</Press>
	);
}

function StationRow({ row, stage, dispatch }: { readonly row: DrawnStation; readonly stage: Stage; readonly dispatch: RegionProps["dispatch"] }) {
	const controls = useControls(dispatch);
	const fixing = useOpening(dispatch, stage, "fix", { stationId: row.stationId, machine: row.machine });
	const letGoKey = controlKey("letGo", row.key);
	const phase = STATION_PHASE[row.phase];
	const open = row.fixer === null || stage.openSession === undefined ? null : () => stage.openSession!(row.fixer!, "replace");
	const failure = controls.state(letGoKey).failure ?? fixing.failure ?? undefined;
	return (
		<div data-station-fix={row.key} data-phase={row.phase} className="border-b border-solid border-line">
			<div className="flex items-center gap-1 pr-1">
				<button
					type="button"
					disabled={open === null}
					className={cx("grid min-h-[44px] w-full min-w-0 cursor-pointer appearance-none items-center gap-3 border-0 bg-transparent px-3 py-1.5 text-left [grid-template-columns:auto_minmax(0,1fr)] hover:bg-hover focus-visible:outline-accent", open === null && "cursor-default")}
					onClick={() => open?.()}
				>
					<StateDot state={phase.dot} />
					<span className="flex min-w-0 flex-col">
						<span className="truncate text-row-title text-ink">{row.title} · {phase.word}</span>
						<span className="truncate text-meta text-muted">{row.meta}</span>
					</span>
				</button>
				{phase.presses.includes("fix") ? <Press kind="primary" size="sm" icon="wrench" busy={fixing.busy} onClick={fixing.press}>Fix in Upkeep</Press> : null}
				{phase.presses.includes("letGo") && row.fix !== null ? <Press kind="quiet" size="sm" icon="x" busy={controls.state(letGoKey).busy === true} onClick={() => controls.run(letGoKey, "letGo", { fix: row.fix })}>Let it go</Press> : null}
			</div>
			{failure === undefined ? null : <Banner tone="lost">{failure}</Banner>}
		</div>
	);
}

function StationsBlock({ rows, stage, dispatch }: { readonly rows: readonly DrawnStation[]; readonly stage: Stage; readonly dispatch: RegionProps["dispatch"] }) {
	if (rows.length === 0) return null;
	return (
		<section aria-label="Stations" data-upkeep-stations="">
			<div className="sticky top-0 z-[1] bg-surface"><Plate label="Stations" count={rows.length} /></div>
			{rows.map((row) => <StationRow key={row.key} row={row} stage={stage} dispatch={dispatch} />)}
		</section>
	);
}

function ClonesBlock({ clones }: { readonly clones: DrawnClones }) {
	const now = useNow();
	if (clones.sweep === null && clones.kept.length === 0) return null;
	return (
		<section aria-label="Clones" data-upkeep-clones="" className="border-b border-line">
			<div className="sticky top-0 z-[1] bg-surface"><Plate label="Clones" count={clones.kept.length} /></div>
			{clones.sweep === null ? null : <p className="m-0 px-3 py-1.5 text-meta text-muted">{sweepLineOf(clones.sweep, now)}</p>}
			{clones.kept.map((kept) => (
				<p key={kept.slot} data-kept-clone={kept.slot} className="m-0 truncate px-3 py-1.5 text-meta text-ink">{kept.label} · {kept.reason}</p>
			))}
		</section>
	);
}

function TierBlock({ tier, stage }: { readonly tier: Tier; readonly stage: Stage }) {
	return (
		<div data-tier={tier.phase}>
			<div className="sticky top-0 z-[1] bg-surface"><Plate label={tier.label} count={tier.cases.length} /></div>
			{tier.cases.map((drawn) => <CaseRow key={drawn.id} drawn={drawn} stage={stage} />)}
		</div>
	);
}

export default function UpkeepView({ draw, dispatch, stage }: RegionProps<UpkeepDraw>) {
	if (draw === null) return null;
	return (
		<>
			<RegionActions>
				<UplifterModels agents={draw.agents} dispatch={dispatch} />
				<KeeperPress dispatch={dispatch} stage={stage} />
				<ReportPress dispatch={dispatch} stage={stage} kind="quiet" />
			</RegionActions>
			<div data-upkeep-page="" className="px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0">
				<WatcherStrip watcher={draw.watcher} agents={draw.agents} dispatch={dispatch} />
				<StationsBlock rows={draw.stations} stage={stage} dispatch={dispatch} />
				<ClonesBlock clones={draw.clones} />
				{draw.tiers.length === 0
					? <EmptyState icon="wrench" verb={<ReportPress dispatch={dispatch} stage={stage} kind="primary" />}>No reports of problems with Tend</EmptyState>
					: draw.tiers.map((tier) => <TierBlock key={tier.phase} tier={tier} stage={stage} />)}
			</div>
		</>
	);
}

export { presentUpkeep as present } from "./presentation";
