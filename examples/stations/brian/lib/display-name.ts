const MAX_DISPLAY_NAME_LENGTH = 80;
const SEPARATOR = " · ";

export const boundedDisplayName = (identity: string, title: string): string => {
	const prefix = `${identity}${SEPARATOR}`;
	const complete = `${prefix}${title}`;
	if (complete.length <= MAX_DISPLAY_NAME_LENGTH) return complete;
	const titleBudget = MAX_DISPLAY_NAME_LENGTH - prefix.length;
	if (titleBudget < 2) {
		throw new Error("The session identity is too long for a display name.");
	}
	let truncated = "";
	for (const character of title) {
		if (truncated.length + character.length > titleBudget - 1) break;
		truncated += character;
	}
	return `${prefix}${truncated}…`;
};

export const identityFromDisplayName = (displayName: string): string | undefined => {
	const separator = displayName.indexOf(SEPARATOR);
	return separator < 1 ? undefined : displayName.slice(0, separator);
};

export const titleFromDisplayName = (displayName: string): string => {
	const separator = displayName.indexOf(SEPARATOR);
	return separator < 1 ? displayName : displayName.slice(separator + SEPARATOR.length);
};
