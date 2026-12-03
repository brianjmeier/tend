import type { Json, Tend } from "tend"

export const NO_CHECKOUT = "This garden holds no checkout of its repository, so its backlog cannot be read: choose the repository on the garden's board."

export const mainUnreadWords = (said: string): string => `The backlog cannot be read: origin/main is not in this garden's checkout as last fetched (${said}).`

export const backlogOf = async (tend: Tend): Promise<Json> => ({ from: String(tend.build), groups: [], items: [] })
