import { useEffect, useRef, useState } from "react";
import {
	cx,
	FOCUS_RING,
	Icon,
	LegacyModelSection,
	ProgramMark,
	ProviderModelMenu,
	useDismiss,
	type RegionProps,
	type RegionStart,
	type ProgramMenuTimers,
} from "tend/kit";

import { messageOf } from "./lib/errors";

type Program = { readonly id: string; readonly label: string; readonly icon?: string; readonly available: boolean; readonly reason?: string };
type Model = { readonly value: string; readonly name: string; readonly provider?: string; readonly legacy?: boolean; readonly cost?: { readonly input: number; readonly output: number } };
type Catalog = { readonly program: string; readonly models: readonly Model[]; readonly selectable: boolean; readonly retry: boolean; readonly note: string | null; readonly message: string | null };
const unavailableCatalog = (program: string): Catalog => ({ program, models: [], selectable: false, retry: true, note: null, message: "Model catalog unavailable for this provider." });
/* A cold cache can finish discovery at its 15 s deadline. With immediate
	answers these reads fall at 0, 1, 3, 7, 11, 15 and 19 s. Each tab visit
	gets one finite budget; switching away cancels it, returning starts anew. */
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 4_000, 4_000, 4_000] as const;
const WINDOW_TIMERS: ProgramMenuTimers = {
	setTimeout: (callback, ms) => setTimeout(callback, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const costOf = (value: unknown): Model["cost"] => {
	if (typeof value !== "object" || value === null) return undefined;
	const cost = value as { input?: unknown; output?: unknown };
	return typeof cost.input === "number" && Number.isFinite(cost.input) && cost.input >= 0 &&
		typeof cost.output === "number" && Number.isFinite(cost.output) && cost.output >= 0
		? { input: cost.input, output: cost.output }
		: undefined;
};

/** Keep the upstream path that distinguishes routes with the same name. */
const routeLabel = (row: Model, programLabel: string): string => {
	if (row.provider === undefined) return row.value.includes("/") ? row.value : programLabel;
	const route = row.value.startsWith(`${row.provider}/`) ? row.value.slice(row.provider.length + 1) : row.value;
	const slash = route.lastIndexOf("/");
	return slash < 0 ? row.provider : `${row.provider}/${route.slice(0, slash)}`;
};

/** Only a catalog for the selected program may supply exact model values. */
const catalogOf = (answer: object, program: string): Catalog => {
	const row = answer as { status?: unknown; sourceProgram?: unknown; sourceSessionId?: unknown; models?: unknown; catalog?: unknown; selectable?: unknown };
	if (row.sourceProgram !== program) return unavailableCatalog(program);
	if (row.status !== "ok" || !Array.isArray(row.models)) {
		return unavailableCatalog(program);
	}
	const age = typeof row.catalog === "object" && row.catalog !== null ? row.catalog as { updatedAt?: unknown; stale?: unknown; selectable?: unknown } : null;
	const updatedAt = age !== null && typeof age.updatedAt === "string" && Number.isFinite(Date.parse(age.updatedAt)) &&
		typeof age.stale === "boolean" && typeof age.selectable === "boolean" ? new Date(age.updatedAt).toISOString() : null;
	const live = row.catalog === undefined && typeof row.sourceSessionId === "string" && row.sourceSessionId.length > 0;
	const selectable = row.selectable === true && (updatedAt !== null ? age?.selectable === true : live);
	const freshness = age?.selectable === false ? " · too old to select; waiting for refresh" :
		!selectable ? " · selection unavailable; waiting for refresh" : age?.stale ? " · may be stale" : "";
	const note = updatedAt === null ? live ? "Models from an active session." : "Catalog freshness is unverified; retry shortly." :
		`Catalog updated ${updatedAt.slice(0, 16).replace("T", " ")} UTC${freshness}`;
	const models = row.models.flatMap((value: unknown): Model[] => {
		if (typeof value !== "object" || value === null) return [];
		const model = value as { id?: unknown; value?: unknown; name?: unknown; label?: unknown; provider?: unknown; legacy?: unknown; cost?: unknown };
		const exact = typeof model.value === "string" && model.value !== "" ? model.value : typeof model.id === "string" && model.id !== "" ? model.id : null;
		if (exact === null) return [];
		const name = typeof model.label === "string" && model.label !== "" ? model.label : typeof model.name === "string" && model.name !== "" ? model.name : exact;
		const cost = costOf(model.cost);
		return [{ value: exact, name, ...(typeof model.provider === "string" && model.provider !== "" ? { provider: model.provider } : {}), ...(typeof model.legacy === "boolean" ? { legacy: model.legacy } : {}), ...(cost === undefined ? {} : { cost }) }];
	});
	return { program, models, selectable, retry: !selectable || age?.stale === true, note, message: models.length === 0 ? "No models are listed for this provider." : null };
};

export function NewWorkerModelPicker({ stationId, start, program, model, blocked, dispatch, onChoose, retryTimers = WINDOW_TIMERS }: {
	readonly stationId: string;
	readonly start: RegionStart;
	readonly program: string | null;
	readonly model: string;
	readonly blocked: boolean;
	readonly dispatch: RegionProps["dispatch"];
	readonly onChoose: (program: string, model: string) => void;
	readonly retryTimers?: ProgramMenuTimers;
}) {
	const selected = program ?? start.agent.program;
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState(selected);
	const [query, setQuery] = useState("");
	const [programs, setPrograms] = useState<readonly Program[]>([]);
	const [programLoading, setProgramLoading] = useState(false);
	const [programFailure, setProgramFailure] = useState<string | null>(null);
	const [catalog, setCatalog] = useState<{ readonly stationId: string; readonly answer: Catalog } | null>(null);
	const container = useRef<HTMLDivElement>(null);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	useDismiss(open, (target) => target instanceof Node && container.current?.contains(target) === true, () => setOpen(false));
	useEffect(() => {
		if (!open) return;
		const abort = new AbortController();
		setPrograms([]);
		setProgramFailure(null);
		setProgramLoading(true);
		void start.programs(abort.signal).then((answer) => {
			if (abort.signal.aborted) return;
			setPrograms(answer.programs.map((row) => ({ id: row.id, label: row.label, available: row.available, ...(row.reason === undefined ? {} : { reason: row.reason }), ...(row.icon === undefined ? {} : { icon: row.icon }) })));
			setProgramFailure(null);
			setProgramLoading(false);
		}, (error: unknown) => { if (!abort.signal.aborted) { setPrograms([]); setProgramFailure(messageOf(error)); setProgramLoading(false); } });
		return () => abort.abort();
	}, [open, stationId, start.programs]);
	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		let timer: unknown = null;
		let retries = 0;
		setCatalog(null);
		const schedule = (retry: boolean) => {
			if (!retry || retries === RETRY_DELAYS_MS.length) return;
			timer = retryTimers.setTimeout(read, RETRY_DELAYS_MS[retries++]!);
		};
		const read = () => {
			timer = null;
			void dispatchRef.current("models", { program: tab }).then(
				(answer) => {
					if (cancelled) return;
					const next = catalogOf(answer, tab);
					setCatalog({ stationId, answer: next });
					schedule(next.retry);
				},
				() => {
					if (cancelled) return;
					setCatalog({ stationId, answer: unavailableCatalog(tab) });
					schedule(true);
				},
			);
		};
		read();
		return () => { cancelled = true; if (timer !== null) retryTimers.clearTimeout(timer); };
	}, [open, stationId, tab, retryTimers]);
	useEffect(() => {
		if (!open) return;
		setTab(selected);
		setQuery("");
	}, [open, selected]);
	useEffect(() => { if (blocked) setOpen(false); }, [blocked]);
	const rows = programs.some((row) => row.id === selected)
		? programs
		: [{ id: selected, label: selected === start.agent.program ? start.agent.label ?? selected : selected, available: false, reason: "Provider availability is not confirmed.", ...(start.agent.icon === undefined || selected !== start.agent.program ? {} : { icon: start.agent.icon }) }, ...programs];
	const face = rows.find((row) => row.id === selected)!;
	const available = !programLoading && programFailure === null && programs.find((row) => row.id === tab)?.available === true;
	const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
	const displayedCatalog = catalog?.stationId === stationId && catalog.answer.program === tab ? catalog.answer : null;
	const canChoose = available && displayedCatalog?.selectable === true;
	const shown = (displayedCatalog?.models ?? []).filter((row) => terms.every((term) => `${row.name} ${row.value} ${row.provider ?? ""}`.toLocaleLowerCase().includes(term)));
	const current = shown.filter((row) => row.legacy !== true);
	const legacy = shown.filter((row) => row.legacy === true);
	const tabLabel = rows.find((row) => row.id === tab)?.label ?? tab;
	const choose = (route: string) => { if (!canChoose || !displayedCatalog.models.some((row) => row.value === route)) return; onChoose(tab, route); setOpen(false); };
	const modelRow = (row: Model) => <button key={row.value} type="button" aria-pressed={tab === selected && row.value === model} aria-label={`${row.name}, ${row.value}`} title={row.value} disabled={!canChoose}
		className={cx("flex min-h-11 w-full flex-col rounded-row border-0 bg-transparent px-2 py-2 text-left text-ui text-ink hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40", FOCUS_RING)}
		onClick={() => choose(row.value)}><span>{row.name}</span><span className="break-all font-mono text-fact text-muted">{routeLabel(row, tabLabel)}</span>
		{row.cost === undefined ? null : <span className="font-mono text-fact text-muted">${row.cost.input} in · ${row.cost.output} out / 1M</span>}</button>;
	return <div ref={container} className="relative flex min-w-0 items-center" data-new-worker-model-picker="">
		<button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`Provider and model: ${face.label}, ${model || "default"}`} disabled={blocked}
			className={cx("flex h-6 min-w-0 max-w-[220px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover", FOCUS_RING)}
			onClick={() => setOpen((held) => !held)}>
			<ProgramMark program={face.id} label={face.label} icon={face.icon} size={14} />
			<span className="truncate text-ui text-ink">{model || "Model"}</span>
			<Icon name="chevron_d" size={10} />
		</button>
		{open ? <ProviderModelMenu
			programs={rows} selectedId={tab} currentId={selected} showModels onTab={(id) => { setTab(id); setQuery(""); }}
			search={query} onSearch={setQuery} other={null}
			models={<div className="flex flex-col gap-1">
				{displayedCatalog === null ? <p role="status" className="m-0 px-2 py-2 text-meta text-muted">Loading models…</p> : null}
				{current.map(modelRow)}
				<LegacyModelSection key={tab} count={legacy.length} searching={query.trim() !== ""} initiallyExpanded={tab === selected && legacy.some((row) => row.value === model)}>{legacy.map(modelRow)}</LegacyModelSection>
				{displayedCatalog?.message === null && shown.length === 0 ? <p className="m-0 px-2 text-meta text-muted">No matching models</p> : null}
				{displayedCatalog?.note ? <p role="status" className="m-0 px-2 py-1 text-meta text-muted">{displayedCatalog.note}</p> : null}
				{displayedCatalog?.message ? <p role="status" className="m-0 px-2 py-1 text-meta text-muted">{displayedCatalog.message}</p> : null}
				{!available && !programLoading && programFailure === null ? <p role="status" className="m-0 px-2 py-1 text-meta text-muted">{rows.find((row) => row.id === tab)?.reason ?? "This provider is unavailable."}</p> : null}
			</div>}
			status={<>{programLoading ? <p role="status" className="m-0 px-2 text-meta text-muted">Loading providers…</p> : null}{programFailure === null ? null : <p role="status" className="m-0 px-2 text-meta text-red">{programFailure}</p>}</>}
		/> : null}
	</div>;
}
