const lines = (...statements: readonly string[]): string => statements.join("\n")

export const PULL_REQUEST_TEMPLATE = lines('root = Stack("stack", [head, strips, page, needs, pulls])', "head = Head([])", "strips = Strips()", 'page = Page("canvas")', 'needs = Region("asks")', 'pulls = Listed("landable")')
