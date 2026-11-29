import { lines } from "../../../../packages/kit/src/part"

const SHARED = ['root = Stack("stack", [head, talk])', "head = Head([strips])", "strips = Strips()", 'asks = Asks("inside")', "regions = Regions()"]

export const GARDEN = lines(...SHARED, 'talk = Conversation("Talk", [asks, waiting, regions])', 'waiting = Proposals("asks")')

export const GARDEN_WITHOUT_ASKS = lines(...SHARED, 'talk = Conversation("Talk", [asks, regions])')

export const HEAD_ALONE = 'root = Stack("stack", [Head([])])'

export const TENDY_ALONE = 'root = Stack("stack", [Tendy()])'
