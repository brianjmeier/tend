type DraftSession = { readonly unlisted?: true; readonly lastPromptAt?: string };

export const isSpoken = (session: DraftSession): boolean => session.lastPromptAt !== undefined;

export const isOpenDraft = (session: DraftSession): boolean => session.unlisted === true && !isSpoken(session);
