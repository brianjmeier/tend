const lines = (...statements: readonly string[]): string => statements.join("\n")

export const PULL_REQUEST_TEMPLATE = lines('root = Stack("stack", [head, asks, page, waiting, pulls, regions])', "head = Head([strips])", "strips = Strips()", 'asks = Asks("inside")', 'page = Page("canvas")', 'waiting = Proposals("asks")', 'pulls = Listed("landable")', "regions = Regions()")
