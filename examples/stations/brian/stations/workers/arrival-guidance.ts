/** What a session hears when it moves into Workers from Pull Requests: the
 *  fixer is a frontline Worker from here, in the same conversation and the
 *  same checkout, and Pull Requests no longer briefs it or reads its reports. */
export const arrivalBrief = (stations: { workers: string; prs: string }, goal: string): string => [
	"You were moved into Workers from Pull Requests. You are a frontline Worker now: the same conversation, the same checkout and branch, and the work you were doing there is yours to finish here.",
	goal.trim() === "" ? null : `Pull Requests had you on: ${goal.trim()}`,
	`Pull Requests no longer briefs you or reads your reports — do not call \`actions.${stations.prs}.report\` again, and drop any instruction from its briefs to file one. Its landing rules (push or hold for the person's eyes) stop at this message.`,
	`Work as any Worker: commit on this branch and push. When the work is done, hand the PR back to Pull Requests with \`actions.${stations.workers}.to-prs\` and its number, then end your turn. Only when a question the person must answer blocks the work, ask it in one or two sentences and wait for them.`,
	"Now say in one or two sentences where the work stands — what you changed, what is pushed, what is committed but held, what is uncommitted — then carry on.",
].filter((line): line is string => line !== null).join("\n\n");
