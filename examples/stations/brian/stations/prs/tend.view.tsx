import { EmptyState, type RegionProps } from "tend/kit";

import type { RetiringDraw } from "./lib/pr-station/retiring";

export default function RetiringPrsView({ draw, sessions }: RegionProps<RetiringDraw>) {
	if (draw?.waiting) return <EmptyState icon="git">{draw.waiting}</EmptyState>;
	return <EmptyState icon="git">{sessions.length === 0 ? "Pull Requests is now Fixers and Reviewers." : `${sessions.length} sessions still move to Fixers and Reviewers.`}</EmptyState>;
}
