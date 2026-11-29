import { lines } from "../../../../packages/kit/src/part"

export const GARDEN = lines(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'talk = Conversation("Talk", [asks, waiting, regions])',
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  "regions = Regions()",
)

export const HEAD_ALONE = 'root = Stack("stack", [Head([])])'
