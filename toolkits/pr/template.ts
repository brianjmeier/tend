const lines = (...statements: readonly string[]): string => statements.join("\n")

export const PULL_REQUEST_TEMPLATE = lines('root = Stack("stack", [head, pulls])', "head = Head([])", 'pulls = Stack("row", [])')
