type Lead = { skill: string; grants: (sessionId: string) => readonly { operations: readonly string[] }[] };

/** Every `actions.<station>.<verb>` a lead's skill names that its grants leave out. */
export const ungrantedActions = (lead: Lead): string[] => {
	const granted = new Set(lead.grants("lead-1").flatMap((grant) => grant.operations));
	const named = new Set([...lead.skill.matchAll(/actions\.[A-Za-z]+\.[A-Za-z-]+/g)].map((match) => match[0]));
	return [...named].filter((operation) => !granted.has(operation));
};
