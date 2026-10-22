import type { ReactNode } from "react";
import { cx, FOCUS_RING, Icon, StateDot } from "tend/kit";

import { LIFE_OF_ATTENTION, type Attention, type InboxCell } from "../inbox";
import type { Project, ProjectCell } from "./index";

/** What a project cell folds by inside its scope (a tier, or a plate's tier). */
export const projectFoldOf = (scope: string, cell: ProjectCell<unknown>): string | null =>
	cell.headed ? `${scope}:${cell.project.id}` : null;

/** A bare cell is always open; a headed one unless the person folded it. */
export const isProjectCellOpen = (scope: string, cell: ProjectCell<unknown>, folds: ReadonlySet<string>): boolean => {
	const fold = projectFoldOf(scope, cell);
	return fold === null || !folds.has(fold);
};

/** A headed project cell: chevron · its tier's dot · name · count, the rows
 *  under it only while open. Folded, the dot and count still say what waits. */
function ProjectGroup({ project, attention, count, open, onToggle, children }: {
	readonly project: Project;
	readonly attention: Attention;
	readonly count: number;
	readonly open: boolean;
	readonly onToggle: () => void;
	readonly children: ReactNode;
}) {
	return (
		<div data-project={project.id}>
			<button
				type="button"
				aria-expanded={open}
				className={cx("flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] pb-1 pt-2 text-left text-meta font-medium text-muted hover:bg-hover", FOCUS_RING)}
				onClick={onToggle}
			>
				<span className="text-faint">
					<Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
				</span>
				<StateDot state={LIFE_OF_ATTENTION[attention]} />
				<span className="truncate">{project.name}</span>
				<span className="font-mono text-fact font-normal text-faint">{count}</span>
			</button>
			{open ? children : null}
		</div>
	);
}

/** A cell's rows: bare, or under its project's header when headed. */
export function ProjectCellRows({ cell, scope, folds, onToggle, children }: {
	readonly cell: InboxCell<unknown>;
	readonly scope: string;
	readonly folds: ReadonlySet<string>;
	readonly onToggle: (fold: string) => void;
	readonly children: ReactNode;
}) {
	const fold = projectFoldOf(scope, cell);
	if (fold === null || !cell.headed) return <>{children}</>;
	return (
		<ProjectGroup project={cell.project} attention={cell.rows[0]!.attention} count={cell.rows.length} open={!folds.has(fold)} onToggle={() => onToggle(fold)}>
			{children}
		</ProjectGroup>
	);
}
