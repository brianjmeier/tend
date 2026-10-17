export const isSameRef = (a: { readonly kind: string; readonly id: string }, b: { readonly kind: string; readonly id: string }): boolean => a.kind === b.kind && a.id === b.id
