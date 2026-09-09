/** The branch a lane checks out for a PR: a cross-repository PR's head lives
 *  in a fork Tend has no clone of, so the work happens on the base branch
 *  instead. One rule, shared by the review, hand and fix lanes. */
export const workBranchOf = (pr: {
	isCrossRepository: boolean;
	baseRefName: string;
	headRefName: string;
}): string => (pr.isCrossRepository ? pr.baseRefName : pr.headRefName);
