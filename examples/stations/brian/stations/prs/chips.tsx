import { Chip, Tip } from "tend/kit";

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
