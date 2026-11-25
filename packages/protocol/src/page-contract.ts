import contract from "./page-contract.json"

export type PageFraming = { readonly sandbox: string; readonly policy: string }

export type PageContract = { readonly target: string; readonly words: PageFraming; readonly scripted: PageFraming; readonly object: string; readonly told: readonly string[] }

export const PAGE_CONTRACT: PageContract = contract

export const PAGE_TOLD = PAGE_CONTRACT.told.join(" ")
