import type { ReactNode } from "react";
import { cx, FOCUS_RING, Icon, StateDot } from "tend/kit";

import { LIFE_OF_ATTENTION, type Attention } from "../inbox";
import type { Project, ProjectCell } from "./index";

/** What a project cell folds by inside its scope (a tier, or a plate's tier). */
export const projectFoldOf = (scope: string, project: Pick<Project, "id">): string => `${scope}:${project.id}`;

const foldOfCell = (scope: string, cell: ProjectCell<unknown>): string | null =>
	cell.headed && cell.project !== null ? projectFoldOf(scope, cell.project) : null;

/** A bare cell is always open; a headed one unless the person folded it. */
export const isProjectCellOpen = (scope: string, cell: ProjectCell<unknown>, folds: ReadonlySet<string>): boolean => {
	const fold = foldOfCell(scope, cell);
	return fold === null || !folds.has(fold);
};

/** A headed project cell: chevron · its tier's dot · name · count, the rows
 *  under it only while open. Folded, the dot and count still say what waits. */
export function ProjectGroup({ project, attention, count, open, onToggle, children }: {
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
				className={cx("flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] pb-1 pt-2 text-left text-eyebrow uppercase text-muted hover:bg-hover", FOCUS_RING)}
				onClick={onToggle}
			>
				<span className="text-faint">
					<Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
				</span>
				<StateDot state={LIFE_OF_ATTENTION[attention]} />
				<span className="truncate">{project.name}</span>
				<span className="font-mono text-fact normal-case text-faint">{count}</span>
			</button>
			{open ? children : null}
		</div>
	);
}

/** A cell's rows: bare, or under its project's header when headed. */
export function ProjectCellRows({ cell, attention, scope, folds, onToggle, children }: {
	readonly cell: ProjectCell<unknown>;
	readonly attention: Attention;
	readonly scope: string;
	readonly folds: ReadonlySet<string>;
	readonly onToggle: (fold: string) => void;
	readonly children: ReactNode;
}) {
	const fold = foldOfCell(scope, cell);
	if (fold === null || cell.project === null) return <>{children}</>;
	return (
		<ProjectGroup project={cell.project} attention={attention} count={cell.rows.length} open={!folds.has(fold)} onToggle={() => onToggle(fold)}>
			{children}
		</ProjectGroup>
	);
}
