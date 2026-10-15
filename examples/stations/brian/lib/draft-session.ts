type DraftSession = { readonly unlisted?: true };

export const isOpenDraft = (session: DraftSession): boolean => session.unlisted === true;
