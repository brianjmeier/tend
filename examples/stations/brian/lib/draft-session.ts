export const isOpenDraft = (session: { readonly unlisted?: true; readonly lastPromptAt?: string }): boolean =>
	session.unlisted === true && session.lastPromptAt === undefined;
