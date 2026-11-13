const SUBSTITUTION_ONLY = /^\$\([^)]*\)$/;
const BACKTICKS_ONLY = /^`[^`]*`$/;

export const SHELL_COMMAND_FIX = "pass the file's contents, not a shell command; tool arguments are not run through a shell.";

export const isShellCommandOnly = (text: string): boolean => {
	const trimmed = text.trim();
	return SUBSTITUTION_ONLY.test(trimmed) || BACKTICKS_ONLY.test(trimmed);
};

export const shellCommandRefusal = (what: string, text: string): string | null =>
	isShellCommandOnly(text) ? `${what} is only the shell command ${JSON.stringify(text.trim())}, which nothing ran: ${SHELL_COMMAND_FIX}` : null;
