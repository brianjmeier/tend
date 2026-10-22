const MAX_DEPTH = 32;

type Linked = { readonly sessionId?: string | null; readonly supervisor: string | null };

export const supervisesThrough = (members: readonly Linked[], target: Linked, ancestor: string): boolean => {
	const bySession = new Map(members.flatMap((member): [string, Linked][] => (member.sessionId == null ? [] : [[member.sessionId, member]])));
	let current: Linked | undefined = target;
	for (let depth = 0; current !== undefined && current.supervisor !== null && depth < MAX_DEPTH; depth += 1) {
		if (current.supervisor === ancestor) return true;
		current = bySession.get(current.supervisor);
	}
	return false;
};

export const ancestorsOf = <T extends Linked>(members: readonly T[], target: Linked): T[] => {
	const bySession = new Map(members.flatMap((member): [string, T][] => (member.sessionId == null ? [] : [[member.sessionId, member]])));
	const found: T[] = [];
	let current = target.supervisor === null ? undefined : bySession.get(target.supervisor);
	for (let depth = 0; current !== undefined && depth < MAX_DEPTH; depth += 1) {
		found.push(current);
		current = current.supervisor === null ? undefined : bySession.get(current.supervisor);
	}
	return found;
};
