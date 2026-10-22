import { useEffect, useRef } from "react";
import { Chip, Icon, type RegionStage, Tip } from "tend/kit";
import { type PrFilters as FilterValue, type PrSearchRecord } from "./pr-filters";
import { prCommandCenter } from "./pr-command-center";

export function PrFilters({ value, query, records, stage, onChange, initiallyOpen = false }: {
  readonly value: FilterValue;
  readonly query: string;
  readonly records: readonly PrSearchRecord[];
  readonly stage: RegionStage;
  readonly onChange: (next: FilterValue, query: string) => void;
  readonly initiallyOpen?: boolean;
}) {
  const dispose = useRef<(() => void) | undefined>(undefined);
  const open = () => {
    dispose.current?.();
    dispose.current = stage.openCommandCenter?.(prCommandCenter({
      records, filters: value, query, onApply: onChange,
    }));
  };
  useEffect(() => {
    if (initiallyOpen) open();
    return () => dispose.current?.();
  }, []);
  const active = (value.prs?.length ?? 0) + (value.projects?.length ?? 0) + value.authors.length + value.statuses.length + (query.trim() ? 1 : 0);
  const summary = [
    ...(value.prs ?? []).map(number => `PR · #${number}`),
    ...(value.projects ?? []).map(project => `Project · ${project}`),
    ...value.authors.map(author => `Author · @${author}`),
    ...value.statuses.map(status => `Status · ${status}`),
    ...(query.trim() ? [`Search · ${query}`] : []),
  ].join(" / ");
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <button type="button" aria-haspopup="dialog" aria-label="Filters" disabled={stage.openCommandCenter === undefined}
      className="inline-flex h-7 appearance-none items-center gap-1 rounded-press border border-solid border-line bg-transparent px-2 text-note text-muted cursor-pointer hover:bg-hover hover:text-ink focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40"
      onClick={open}><Icon name="search" size={13} /> Filters{active > 0 ? ` · ${active}` : ""}</button>
    {summary ? <span aria-label="Applied filters" className="text-note text-muted">{summary}</span> : null}
  </div>;
}

export function ProjectChip({ project, onSelect }: { readonly project: string; readonly onSelect: () => void }) {
	return <Tip text={project}>
		<button type="button" aria-label={`Show PRs in ${project}`} onClick={(event) => { event.stopPropagation(); onSelect(); }} className="mr-2 inline-flex max-w-[160px] flex-none cursor-pointer border-0 bg-transparent p-0 rounded-chip focus-visible:outline-accent">
			<Chip mono={false} className="block max-w-full leading-[18px] hover:text-ink">{project}</Chip>
		</button>
	</Tip>;
}

export function PrAuthor({ author, onSelect }: { readonly author: string; readonly onSelect: () => void }) {
	if (!author) return <span className="text-note text-faint">Unknown author</span>;
	return <button type="button" aria-label={`Show PRs by ${author}`} onClick={(event) => { event.stopPropagation(); onSelect(); }} className="inline-flex cursor-pointer border-0 bg-transparent p-0 flex-none items-center gap-1 rounded-press text-note text-muted hover:text-ink focus-visible:outline-accent">
		<span aria-hidden="true" className="inline-grid size-4 place-items-center rounded-full bg-paper-deep font-mono text-[8px]">{author.slice(0, 2).toUpperCase()}</span>
		<span>@{author}</span>
	</button>;
}
