import { Chip, Tip } from "tend/kit";

import { PRIORITY_WORD, type DrawnRow, type Ref } from "./presentation";
import type { Priority } from "./sources/contract";

/* The marks a row wears: the state dot's halo, Linear's priority glyph, the #PR chip. Kit pieces over the view's words. */

/* The amber dot on a row that needs him carries a halo, so it is found down a long page. */
const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
export const dotClassOf = (state: DrawnRow["state"]): string | undefined => (state === "needs" ? HALO : undefined);

const FILLED_BARS: Readonly<Record<Exclude<Priority, "urgent">, number>> = { high: 3, medium: 2, low: 1, none: 0 };
const BAR_HEIGHTS: readonly number[] = [3, 6, 9];

/** Urgent, the only coloured glyph: a 12×12 amber square with a paper `!`. */
const UrgentSquare = () => (
	<g data-urgent="">
		<rect x={1} y={0} width={12} height={12} rx={2} className="fill-amber" />
		<rect x={6.2} y={2.4} width={1.6} height={4.6} rx={0.8} className="fill-paper" />
		<rect x={6.2} y={8.2} width={1.6} height={1.6} rx={0.8} className="fill-paper" />
	</g>
);

/** Three bars rising 3 · 6 · 9, the first `filled` grey, the rest unfilled — never coloured. */
const Bars = ({ filled }: { readonly filled: number }) => (
	<>
		{BAR_HEIGHTS.map((height, bar) => {
			const isFilled = bar < filled;
			return <rect key={height} data-bar={isFilled ? "filled" : "empty"} x={1 + bar * 4.5} y={12 - height} width={3} height={height} rx={1} className={isFilled ? "fill-muted" : "fill-line-strong"} />;
		})}
	</>
);

/** Linear's priority as Linear draws it — one 14×12 SVG, not a kit piece: Urgent the amber square; High, Medium and Low three bars filling 3 · 2 · 1; None three unfilled. */
export function PriorityGlyph({ priority }: { readonly priority: Priority }) {
	const word = PRIORITY_WORD[priority];
	return (
		<svg role="img" aria-label={`Priority · ${word}`} data-priority={priority} viewBox="0 0 14 12" width={14} height={12} className="block">
			<title>{word}</title>
			{priority === "urgent" ? <UrgentSquare /> : <Bars filled={FILLED_BARS[priority]} />}
		</svg>
	);
}

/** The #PR chip: the pull request the builder opened, opening its desk in Pull requests — beside on ⌘. */
export function RefChip({ reference, onOpen }: { readonly reference: Ref; readonly onOpen: (how?: "beside") => void }) {
	return (
		<Tip text={reference.url === undefined ? reference.id : reference.url}>
			<button type="button" data-ref-chip={reference.id} className="inline-flex cursor-pointer border-0 bg-transparent p-0" onClick={(event) => { event.stopPropagation(); onOpen(event.metaKey ? "beside" : undefined); }}>
				<Chip tone="accent">{reference.id}</Chip>
			</button>
		</Tip>
	);
}
