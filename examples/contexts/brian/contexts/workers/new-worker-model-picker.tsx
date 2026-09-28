import { useEffect, useRef, useState } from "react";
import {
	cx,
	FOCUS_RING,
	Icon,
	ProgramMark,
	ProviderModelMenu,
	useDismiss,
	type RegionProps,
	type RegionStart,
} from "tend/kit";

import { messageOf } from "./lib/errors";

type Program = { readonly id: string; readonly label: string; readonly icon?: string };
type Model = { readonly id: string; readonly name: string; readonly cost?: { readonly input: number; readonly output: number } };
type Catalog = { readonly models: readonly Model[]; readonly message: string | null };

const costOf = (value: unknown): Model["cost"] => {
	if (typeof value !== "object" || value === null) return undefined;
	const cost = value as { input?: unknown; output?: unknown };
	return typeof cost.input === "number" && Number.isFinite(cost.input) && cost.input >= 0 &&
		typeof cost.output === "number" && Number.isFinite(cost.output) && cost.output >= 0
		? { input: cost.input, output: cost.output }
		: undefined;
};

/** Only a catalog for the selected program may supply a route. A missing
 * catalog leaves exact route entry available, with its reason visible. */
const catalogOf = (answer: object, program: string): Catalog => {
	const row = answer as { status?: unknown; sourceProgram?: unknown; models?: unknown; message?: unknown };
	if (row.sourceProgram !== program) return { models: [], message: "No model catalog is available for this provider. Enter an exact model value you know." };
	if (row.status !== "ok" || !Array.isArray(row.models)) {
		return { models: [], message: typeof row.message === "string" ? row.message : "No model catalog is available for this provider. Enter an exact model value you know." };
	}
	const models = row.models.flatMap((value: unknown): Model[] => {
		if (typeof value !== "object" || value === null) return [];
		const model = value as { id?: unknown; name?: unknown; cost?: unknown };
		const cost = costOf(model.cost);
		return typeof model.id === "string" && typeof model.name === "string" ? [{ id: model.id, name: model.name, ...(cost === undefined ? {} : { cost }) }] : [];
	});
	return { models, message: models.length === 0 ? "This provider has no listed models. Enter an exact model value you know." : null };
};

export function NewWorkerModelPicker({ contextId, start, program, model, blocked, dispatch, onChoose }: {
	readonly contextId: string;
	readonly start: RegionStart;
	readonly program: string | null;
	readonly model: string;
	readonly blocked: boolean;
	readonly dispatch: RegionProps["dispatch"];
	readonly onChoose: (program: string, model: string) => void;
}) {
	const selected = program ?? start.agent.program;
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState(selected);
	const [query, setQuery] = useState("");
	const [manual, setManual] = useState(model);
	const [programs, setPrograms] = useState<readonly Program[]>([]);
	const [programFailure, setProgramFailure] = useState<string | null>(null);
	const [catalog, setCatalog] = useState<Catalog | null>(null);
	const container = useRef<HTMLDivElement>(null);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	useDismiss(open, (target) => target instanceof Node && container.current?.contains(target) === true, () => setOpen(false));
	useEffect(() => {
		if (!open) return;
		const abort = new AbortController();
		void start.programs(abort.signal).then((answer) => {
			if (abort.signal.aborted) return;
			setPrograms(answer.programs.filter((row) => row.available).map((row) => ({ id: row.id, label: row.label, ...(row.icon === undefined ? {} : { icon: row.icon }) })));
			setProgramFailure(null);
		}, (error: unknown) => { if (!abort.signal.aborted) setProgramFailure(messageOf(error)); });
		return () => abort.abort();
	}, [open, contextId, start.programs]);
	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		setCatalog(null);
		void dispatchRef.current("models", { program: tab }).then(
			(answer) => { if (!cancelled) setCatalog(catalogOf(answer, tab)); },
			(error: unknown) => { if (!cancelled) setCatalog({ models: [], message: messageOf(error) }); },
		);
		return () => { cancelled = true; };
	}, [open, tab]);
	useEffect(() => {
		if (!open) return;
		setTab(selected);
		setManual(model);
		setQuery("");
	}, [open, selected, model]);
	useEffect(() => { if (blocked) setOpen(false); }, [blocked]);
	const rows = programs.some((row) => row.id === selected)
		? programs
		: [{ id: selected, label: selected === start.agent.program ? start.agent.label ?? selected : selected, ...(start.agent.icon === undefined || selected !== start.agent.program ? {} : { icon: start.agent.icon }) }, ...programs];
	const face = rows.find((row) => row.id === selected)!;
	const available = rows.some((row) => row.id === tab);
	const shown = (catalog?.models ?? []).filter((row) => `${row.name} ${row.id}`.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()));
	const choose = (route: string) => { onChoose(tab, route); setOpen(false); };
	return <div ref={container} className="relative flex min-w-0 items-center" data-new-worker-model-picker="">
		<button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`Provider and model: ${face.label}, ${model || "default"}`} disabled={blocked}
			className={cx("flex h-6 min-w-0 max-w-[220px] cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover", FOCUS_RING)}
			onClick={() => setOpen((held) => !held)}>
			<ProgramMark program={face.id} label={face.label} icon={face.icon} size={14} />
			<span className="truncate text-ui text-ink">{model || "Model"}</span>
			<Icon name="chevron_d" size={10} />
		</button>
		{open ? <ProviderModelMenu
			programs={rows} selectedId={tab} currentId={selected} showModels onTab={(id) => { setTab(id); setQuery(""); setManual(id === selected ? model : ""); }}
			search={query} onSearch={setQuery} other={null}
			models={<div className="flex flex-col gap-1">
				{catalog === null ? <p role="status" className="m-0 px-2 py-2 text-meta text-muted">Loading models…</p> : null}
				{shown.map((row) => <button key={row.id} type="button" aria-pressed={tab === selected && row.id === model} disabled={!available}
					className={cx("flex min-h-11 flex-col rounded-row border-0 bg-transparent px-2 py-2 text-left text-ui text-ink hover:bg-hover disabled:opacity-40", FOCUS_RING)}
					onClick={() => choose(row.id)}><span>{row.name}</span><span className="font-mono text-fact text-muted">{row.id}</span>
					{row.cost === undefined ? null : <span className="font-mono text-fact text-muted">${row.cost.input} in · ${row.cost.output} out / 1M</span>}</button>)}
				{catalog?.message === null && shown.length === 0 ? <p className="m-0 px-2 text-meta text-muted">No matching models</p> : null}
				{catalog?.message ? <p role="status" className="m-0 px-2 py-1 text-meta text-muted">{catalog.message}</p> : null}
				<label className="flex flex-col gap-1 px-2 pt-2 text-meta text-muted">Exact model value
					<input value={manual} onChange={(event) => setManual(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && available && manual.trim() !== "") { event.preventDefault(); choose(manual.trim()); } }} placeholder="model or provider/model" className="h-8 rounded-row border border-line-strong bg-card px-2 font-mono text-fact text-ink" />
				</label>
				<div className="flex flex-wrap gap-1 px-2 py-2">
					<button type="button" disabled={!available || manual.trim() === ""} className="rounded-press border border-line px-2 py-1 text-ui text-ink disabled:opacity-40" onClick={() => choose(manual.trim())}>Use model</button>
					<button type="button" disabled={!available} className="rounded-press border border-line px-2 py-1 text-ui text-ink disabled:opacity-40" onClick={() => choose("")}>Use {rows.find((row) => row.id === tab)?.label ?? tab} default</button>
				</div>
			</div>}
			status={programFailure === null ? null : <p role="status" className="m-0 px-2 text-meta text-red">{programFailure}</p>}
		/> : null}
	</div>;
}
