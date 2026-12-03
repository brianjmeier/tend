export type Header = { readonly id: string | null; readonly title: string | null; readonly status: string | null; readonly created: string | null; readonly landed: string | null }

export const headerOf = (text: string): Header => ({ id: null, title: text.length > 0 ? null : null, status: null, created: null, landed: null })

export const readmeOrder = (text: string): readonly string[] => (text.length > 0 ? [] : [])
