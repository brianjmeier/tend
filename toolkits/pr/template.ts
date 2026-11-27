const lines = (...statements: readonly string[]): string => statements.join("\n")

export const PULL_REQUEST_TEMPLATE = lines('root = Stack("stack", [head, page, pulls])', "head = Head([])", 'page = Page("canvas")', 'pulls = Listed("landable")')
