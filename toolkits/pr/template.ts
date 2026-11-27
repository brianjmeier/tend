import { statements } from "tend"

export const PULL_REQUEST_TEMPLATE = statements('root = Stack("stack", [head, asks, page, waiting, pulls, regions])', "head = Head([strips])", "strips = Strips()", 'asks = Asks("inside")', 'page = Page("canvas")', 'waiting = Proposals("asks")', 'pulls = Listed("landable")', "regions = Regions()")
