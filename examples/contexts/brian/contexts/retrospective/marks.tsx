import { Chip, StateWord } from "tend/kit";

import { DISCUSSION_DOT, DISCUSSION_WORD, SEVERITY_TONE, SEVERITY_WORD } from "./presentation";
import type { DrawnDiscussion, DrawnFinding } from "./view";

/* The marks a finding wears wherever it is printed — on its row on the page
   and at the head of its desk: the severity's chip, the discussion's dot and
   word, and the eyebrow both the page's cards and the head print. */

export const EYEBROW = "inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint";

export function SeverityChip({ severity }: { readonly severity: DrawnFinding["severity"] }) {
	return <Chip tone={SEVERITY_TONE[severity]}>{SEVERITY_WORD[severity]}</Chip>;
}

/** The discussion's dot and word, when one stands on the finding. */
export function DiscussionWord({ discussion }: { readonly discussion: DrawnDiscussion | null }) {
	if (discussion === null) return null;
	return (
		<StateWord state={DISCUSSION_DOT[discussion.state]} className="min-w-0 truncate">
			{DISCUSSION_WORD[discussion.state]}
		</StateWord>
	);
}
