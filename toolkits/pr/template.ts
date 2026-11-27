const lines = (...statements: readonly string[]): string => statements.join("\n")

export const PULL_REQUEST_TEMPLATE = lines('root = Stack("stack", [head, strips, asks, page, waiting, pulls])', "head = Head([])", "strips = Strips()", 'asks = Asks("inside")', 'page = Page("canvas")', 'waiting = Proposals("asks")', 'pulls = Listed("landable")')
