import { EmptyState, type RegionProps } from "tend/kit";

export default function RetiringPrsView({ sessions }: RegionProps) {
	return <EmptyState icon="git">{sessions.length === 0 ? "Pull Requests is now Fixers and Reviewers." : `${sessions.length} sessions still move to Fixers and Reviewers.`}</EmptyState>;
}
