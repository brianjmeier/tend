import { useState } from "react";
import { Banner, controlKey, cx, FOCUS_RING, Press, type RegionProps, StateWord, useControls } from "tend/kit";

import { failureWordOf, PHASE_DOT, PHASE_WORD, STATION_PHASE } from "./presentation";
import type { Phase, Spec } from "./memory";
import type { DrawnCase, DrawnStation } from "./view";

const LABEL = "text-meta font-medium text-muted";

const CLOSABLE: readonly Phase[] = ["reading", "asking", "waiting", "queued"];

function SpecBlock({ spec }: { readonly spec: Spec }) {
	return (
		<dl data-spec="" className="m-0 grid gap-1.5 [grid-template-columns:84px_minmax(0,1fr)]">
			<dt className={LABEL}>Problem</dt><dd className="m-0 text-ui text-ink">{spec.problem}</dd>
			<dt className={LABEL}>Cause</dt><dd className="m-0 text-ui text-ink">{spec.cause}</dd>
			<dt className={LABEL}>Change</dt><dd className="m-0 text-ui text-ink">{spec.change}</dd>
			<dt className={LABEL}>Tests</dt><dd className="m-0 text-ui text-ink">{spec.tests}</dd>
		</dl>
	);
}

function SaidBlock({ drawn }: { readonly drawn: DrawnCase }) {
	const said = drawn.said;
	if (said.kind === "conversation") return <p className="m-0 text-ui text-muted">Tell the keeper what went wrong, and where. It finds the place, writes the spec, and a builder fixes it.</p>;
	return (
		<dl data-said="" className="m-0 grid gap-1.5 [grid-template-columns:84px_minmax(0,1fr)]">
			<dt className={LABEL}>Tried</dt><dd className="m-0 text-ui text-ink">{said.tried}</dd>
			<dt className={LABEL}>Happened</dt><dd className="m-0 text-ui text-ink">{said.happened}</dd>
			<dt className={LABEL}>Expected</dt><dd className="m-0 text-ui text-ink">{said.expected}</dd>
			{said.evidence.length === 0 ? null : <><dt className={LABEL}>Lines</dt><dd className="m-0"><pre className="m-0 max-h-[160px] overflow-auto whitespace-pre-wrap font-mono text-fact text-ink">{said.evidence.join("\n")}</pre></dd></>}
		</dl>
	);
}

function Decisions({ drawn, dispatch }: { readonly drawn: DrawnCase; readonly dispatch: RegionProps["dispatch"] }) {
	const controls = useControls(dispatch);
	const [closing, setClosing] = useState(false);
	const [reason, setReason] = useState("");
	const closeKey = controlKey("dismiss", drawn.id);
	const installKey = controlKey("installed", drawn.id);
	const failure = controls.state(closeKey).failure ?? controls.state(installKey).failure;
	if (drawn.phase === "installing") {
		return (
			<div className="flex flex-wrap items-center gap-2">
				<Press kind="primary" size="sm" icon="check" busy={controls.state(installKey).busy === true} onClick={() => controls.run(installKey, "installed", { report: drawn.id })}>Installed</Press>
				{failure === undefined ? null : <Banner tone="lost">{failure}</Banner>}
			</div>
		);
	}
	if (!CLOSABLE.includes(drawn.phase)) return null;
	return (
		<div className="grid gap-2">
			<div className="flex flex-wrap items-center gap-2">
				<Press kind="quiet" size="sm" icon="x" onClick={() => setClosing(!closing)}>Not a Tend problem</Press>
			</div>
			{!closing ? null : (
				<form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); if (reason.trim().length > 0) controls.run(closeKey, "dismiss", { report: drawn.id, reason: reason.trim() }) }}>
					<input
						aria-label="Why it is not a Tend problem"
						placeholder="Why — the reporters are told"
						value={reason}
						onChange={(event) => setReason(event.target.value)}
						className={cx("min-w-[240px] flex-1 rounded-press border border-line-strong bg-paper px-2 py-1 text-ui text-ink outline-none", FOCUS_RING)}
					/>
					<Press kind="quiet" size="sm" icon="check" busy={controls.state(closeKey).busy === true} disabled={reason.trim().length === 0} onClick={() => controls.run(closeKey, "dismiss", { report: drawn.id, reason: reason.trim() })}>Close it</Press>
				</form>
			)}
			{failure === undefined ? null : <Banner tone="lost">{failure}</Banner>}
		</div>
	);
}

export function ReportHead({ drawn, dispatch, back }: { readonly drawn: DrawnCase; readonly dispatch: RegionProps["dispatch"]; readonly back: () => void }) {
	return (
		<div data-report-head={drawn.id} className="mx-auto flex w-[800px] max-w-full flex-col gap-3 px-5 pb-4 pt-[18px]">
			<nav aria-label="Where you are" className="flex items-center gap-1 text-meta text-muted">
				<Press kind="quiet" size="sm" icon="back" onClick={back}>Upkeep</Press>
				<span aria-hidden="true">›</span>
				<span className="font-mono text-fact">{drawn.id}</span>
			</nav>
			<div className="flex flex-col gap-1">
				<StateWord state={PHASE_DOT[drawn.phase]}>{drawn.id} · {PHASE_WORD[drawn.phase]}</StateWord>
				<h1 className="m-0 text-pane-title font-semibold text-ink">{drawn.title}</h1>
				<span className="text-meta text-muted">{drawn.byline}</span>
			</div>
			<SaidBlock drawn={drawn} />
			{drawn.facts.length === 0 ? null : (
				<dl aria-label="Attached by Tend" className="m-0 grid gap-1 rounded-press bg-hover px-3 py-2 [grid-template-columns:84px_minmax(0,1fr)]">
					{drawn.facts.map((fact) => <div key={fact.k} className="contents"><dt className={LABEL}>{fact.k}</dt><dd className="m-0 break-words font-mono text-fact text-ink">{fact.v}</dd></div>)}
				</dl>
			)}
			{drawn.question === null ? null : <p className="m-0 text-ui text-ink">{drawn.question}</p>}
			{drawn.spec === null ? null : <SpecBlock spec={drawn.spec} />}
			{drawn.outcome.kind === "dismissed" ? <p className="m-0 text-ui text-muted">Not a Tend problem, said {drawn.outcome.by === "you" ? "you" : "the keeper"}: {drawn.outcome.reason}</p> : null}
			<Decisions drawn={drawn} dispatch={dispatch} />
		</div>
	);
}

export function FixHead({ row, dispatch, back }: { readonly row: DrawnStation; readonly dispatch: RegionProps["dispatch"]; readonly back: () => void }) {
	const controls = useControls(dispatch);
	const letGoKey = controlKey("letGo", row.key);
	const phase = STATION_PHASE[row.phase];
	const failure = controls.state(letGoKey).failure;
	return (
		<div data-fix-head={row.key} className="mx-auto flex w-[800px] max-w-full flex-col gap-3 px-5 pb-4 pt-[18px]">
			<nav aria-label="Where you are" className="flex items-center gap-1 text-meta text-muted">
				<Press kind="quiet" size="sm" icon="back" onClick={back}>Upkeep</Press>
				<span aria-hidden="true">›</span>
				<span className="font-mono text-fact">{row.fix}</span>
			</nav>
			<div className="flex flex-col gap-1">
				<StateWord state={phase.dot}>{row.fix} · {phase.word}</StateWord>
				<h1 className="m-0 text-pane-title font-semibold text-ink">Fix {row.title} on {row.machine}</h1>
				<span className="text-meta text-muted">{row.meta}</span>
			</div>
			<dl data-failure="" className="m-0 grid gap-1.5 [grid-template-columns:84px_minmax(0,1fr)]">
				<dt className={LABEL}>What failed</dt><dd className="m-0 text-ink">{failureWordOf(row.failure.kind)}</dd>
				<dt className={LABEL}>Tend said</dt><dd className="m-0"><pre className="m-0 max-h-[160px] overflow-auto whitespace-pre-wrap font-mono text-fact text-ink">{row.failure.detail}</pre></dd>
			</dl>
			{phase.presses.includes("letGo") && row.fix !== null ? (
				<div className="flex flex-wrap items-center gap-2">
					<Press kind="quiet" size="sm" icon="x" busy={controls.state(letGoKey).busy === true} onClick={() => controls.run(letGoKey, "letGo", { fix: row.fix })}>Let it go</Press>
				</div>
			) : null}
			{failure === undefined ? null : <Banner tone="lost">{failure}</Banner>}
		</div>
	);
}
