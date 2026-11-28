import { statements } from "tend"

import { STATE } from "../board/index"

export const PULL_REQUEST_TEMPLATE = statements('root = Stack("stack", [head, state, asks, page, waiting, pulls, databases, regions])', "head = Head([strips])", "strips = Strips()", STATE, 'asks = Asks("inside")', 'page = Page("canvas")', 'waiting = Proposals("asks")', 'pulls = Listed("landable")', 'databases = Listed("databases")', "regions = Regions()")
