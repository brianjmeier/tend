import { Chip, StateWord } from "tend/kit";

import { DISCUSSION_DOT, DISCUSSION_WORD, SEVERITY_TONE, SEVERITY_WORD } from "./presentation";
import type { DrawnDiscussion, DrawnFinding } from "./view";


export const EYEBROW = "inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint";

export function SeverityChip({ severity }: { readonly severity: DrawnFinding["severity"] }) {
	return <Chip tone={SEVERITY_TONE[severity]}>{SEVERITY_WORD[severity]}</Chip>;
}

export function DiscussionWord({ discussion }: { readonly discussion: DrawnDiscussion | null }) {
	if (discussion === null) return null;
	return (
		<StateWord state={DISCUSSION_DOT[discussion.state]} className="min-w-0 truncate">
			{DISCUSSION_WORD[discussion.state]}
		</StateWord>
	);
}
