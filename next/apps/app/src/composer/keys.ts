export type KeyFacts = { readonly key: string; readonly shiftKey: boolean; readonly composing: boolean }

export const sendsOnEnter = (event: KeyFacts): boolean => event.key === "Enter" && !event.shiftKey && !event.composing
