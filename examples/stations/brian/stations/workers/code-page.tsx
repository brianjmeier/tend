import { useEffect, useState, type ReactNode } from "react";
import type { SavedCode, SavedCodeRun } from "tend";
import { Banner, Chip, CodePreview, Plate, StateDot, useNow, type DeskProps, type DotState } from "tend/kit";

import type { WorkerCard, WorkerRegion } from "./controller";
import type { SavedCodeFact } from "./code-facts";
import { messageOf } from "./lib/errors";
import { ageOf, countWord } from "./lib/text";
import type { MonitorFact, MonitorFactStatus } from "./monitors/monitor-facts";
import type { MonitorResult } from "./lib/worker-monitors";

const CODE_PAGE = "Saved code and monitors · ";

const SHA_SHOWN = 12;

export const codePageKey = (slot: string): string => `${CODE_PAGE}${slot}`;

export const slotOfCodePage = (key: string): string | null => (key.startsWith(CODE_PAGE) ? key.slice(CODE_PAGE.length) : null);

const DOT_OF_STATUS: Readonly<Record<MonitorFactStatus | MonitorResult["status"], DotState>> = {
	ok: "settled",
	alert: "needs",
	error: "broken",
	paused: "resting",
	disabled: "resting",
	pending: "queued",
};

const momentOf = (iso: string, now: number): string => {
	const at = Date.parse(iso);
	if (at - now >= 60_000) return `in ${ageOf(new Date(now).toISOString(), at)}`;
	if (at > now) return "in under a minute";
	if (now - at < 30_000) return "just now";
	return `${ageOf(iso, now)} ago`;
};

const useSavedSource = (dispatch: DeskProps<WorkerRegion, WorkerCard>["dispatch"], sessionId: string | null, revision: string) => {
	const [code, setCode] = useState<readonly SavedCode[] | null>(null);
	const [refusal, setRefusal] = useState<string | null>(null);
	useEffect(() => {
		if (sessionId === null) return;
		let isCurrent = true;
		dispatch("readSavedCode", { sessionId }).then(
			(answer) => {
				if (!isCurrent) return;
				setCode((answer as { code: readonly SavedCode[] }).code);
				setRefusal(null);
			},
			(error: unknown) => {
				if (isCurrent) setRefusal(messageOf(error));
			},
		);
		return () => {
			isCurrent = false;
		};
	}, [dispatch, sessionId, revision]);
	return { code, refusal };
};

function Nothing({ children }: { readonly children: ReactNode }) {
	return <p className="m-0 px-4 py-3 text-meta text-muted">{children}</p>;
}

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div className="flex min-w-0 gap-2">
			<dt className="w-28 flex-none text-muted">{label}</dt>
			<dd className="m-0 min-w-0 text-ink [overflow-wrap:anywhere]">{children}</dd>
		</div>
	);
}

const tookOf = (ms: number): string => (ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`);

function RunWords({ run, now }: { readonly run: SavedCodeRun; readonly now: number }) {
	return (
		<>
			<StateDot state={run.ok ? "settled" : "broken"} />
			<span className="text-muted">{momentOf(run.at, now)}</span>
			<span className="text-muted">{tookOf(run.ms)}</span>
			{run.ok ? <span className="text-ink">ok</span> : <span className="min-w-0 text-red [overflow-wrap:anywhere]">{run.error}</span>}
		</>
	);
}

function LastRun({ fact, now }: { readonly fact: Pick<SavedCodeFact, "lastRun" | "runs">; readonly now: number }) {
	return (
		<div role="group" aria-label="Last run" className="flex min-w-0 flex-wrap items-center gap-2 text-meta">
			{fact.lastRun === null ? <span className="text-muted">never run</span> : <RunWords run={fact.lastRun} now={now} />}
			{fact.runs === 0 ? null : <span className="text-faint">{countWord(fact.runs, "run")}</span>}
		</div>
	);
}

function SavedEntry({ record, ran, now }: { readonly record: SavedCode; readonly ran: Pick<SavedCodeFact, "lastRun" | "runs"> | undefined; readonly now: number }) {
	return (
		<article aria-label={record.name} className="flex flex-col gap-1 border-b border-line px-4 py-3">
			<div className="flex min-w-0 flex-wrap items-center gap-2 text-meta">
				<span className="font-mono text-ink">{record.name}</span>
				<Chip>{record.kind}</Chip>
				<span className="text-muted">revision {record.revision}</span>
				<span className="text-muted">saved {ageOf(record.savedAt, now)} ago</span>
				<span className="font-mono text-faint" title={record.sha256}>{record.sha256.slice(0, SHA_SHOWN)}</span>
			</div>
			{record.kind === "program" && ran !== undefined ? <LastRun fact={ran} now={now} /> : null}
			<CodePreview source={record.source} />
		</article>
	);
}

function ResultStrip({ recent, now }: { readonly recent: readonly MonitorResult[]; readonly now: number }) {
	return (
		<ul aria-label="Last results" className="m-0 flex list-none items-center gap-1 p-0">
			{recent.map((result) => {
				const words = `${result.status}, ${momentOf(result.at, now)}`;
				return (
					<li key={result.at} aria-label={words} title={words} className="flex">
						<StateDot state={DOT_OF_STATUS[result.status]} size={9} />
					</li>
				);
			})}
		</ul>
	);
}

function MonitorEntry({ fact, now }: { readonly fact: MonitorFact; readonly now: number }) {
	return (
		<article aria-label={fact.name} className="flex flex-col gap-2 border-b border-line px-4 py-3">
			<div className="flex min-w-0 items-center gap-2 text-meta">
				<StateDot state={DOT_OF_STATUS[fact.status]} />
				<span className="font-mono text-ink">{fact.name}</span>
				<span className="text-muted">{fact.status}</span>
				{fact.recent.length === 0 ? null : <ResultStrip recent={fact.recent} now={now} />}
			</div>
			<dl className="m-0 flex flex-col gap-1 text-meta">
				{fact.description === undefined || fact.description === "" ? null : <Fact label="Watches">{fact.description}</Fact>}
				{fact.summary === null ? null : <Fact label="Last said">{fact.summary}</Fact>}
				<Fact label="Fires">{fact.when}</Fact>
				<Fact label="Then">{fact.then}</Fact>
				<Fact label="Enabled">{fact.enabled ? "on" : "off"}</Fact>
				{fact.at === null ? null : <Fact label="Last run">{momentOf(fact.at, now)}</Fact>}
				{fact.alertedAt === null ? null : <Fact label="Last alert">{momentOf(fact.alertedAt, now)}</Fact>}
				<Fact label="Runs">{fact.runs}</Fact>
				<Fact label="Errors in a row">{fact.failures}</Fact>
				{fact.next === null ? null : <Fact label="Next run">{momentOf(fact.next, now)}</Fact>}
			</dl>
		</article>
	);
}

export function CodePage({ draw, dispatch, staged }: DeskProps<WorkerRegion, WorkerCard>) {
	const now = useNow();
	const slot = slotOfCodePage(staged);
	const sessionId = draw?.workers.find((worker) => worker.slot === slot)?.sessionId ?? null;
	const listed = sessionId === null ? [] : (draw?.saved?.[sessionId] ?? []);
	const monitors = sessionId === null ? [] : (draw?.monitors?.[sessionId] ?? []);
	const { code, refusal } = useSavedSource(dispatch, sessionId, listed.map((entry) => `${entry.name}@${entry.revision}`).join(","));
	return (
		<div className="flex min-w-0 flex-col">
			<section aria-label="Saved code" className="flex flex-col">
				<Plate label="Saved code" count={listed.length} />
				{refusal === null ? null : <Banner tone="lost">{refusal}</Banner>}
				{sessionId === null || code?.length === 0 ? <Nothing>Nothing saved</Nothing> : null}
				{(code ?? []).map((record) => <SavedEntry key={record.name} record={record} ran={listed.find((fact) => fact.name === record.name)} now={now} />)}
			</section>
			<section aria-label="Monitors" className="flex flex-col">
				<Plate label="Monitors" count={monitors.length} />
				{monitors.length === 0 ? <Nothing>No monitors</Nothing> : null}
				{monitors.map((fact) => <MonitorEntry key={fact.id} fact={fact} now={now} />)}
			</section>
		</div>
	);
}
