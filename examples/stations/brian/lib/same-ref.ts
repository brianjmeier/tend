import type { IdentityChange, SessionRef } from "tend"

export const isSameRef = (a: { readonly kind: string; readonly id: string }, b: { readonly kind: string; readonly id: string }): boolean => a.kind === b.kind && a.id === b.id

export const wearing =
  (ref: SessionRef): IdentityChange =>
  (identity) => (identity.refs.some((worn) => isSameRef(worn, ref)) ? identity : { ...identity, refs: [...identity.refs, ref] })
