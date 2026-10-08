import type { ReactNode } from "react";
import { cx, FOCUS_RING, Icon, StateDot } from "tend/kit";

import { LIFE_OF_ATTENTION, type Attention, type Project } from "./inbox";

/** What a project cell folds by inside its tier. */
export const projectFoldOf = (attention: Attention, project: Project): string => `${attention}:${project.id}`;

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
