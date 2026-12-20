import { KIT_LANGUAGE } from "../../../../packages/kit/src/kit";
import { lines } from "../../../../packages/kit/src/part";

const COMMENTS = 'Comments("right")';

export const COMMENTS_ON_OLDER_BOARDS = KIT_LANGUAGE.parse(
  `root = ${COMMENTS}`,
).root;

const SHARED = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("inside")',
  "regions = Regions()",
  `comments = ${COMMENTS}`,
];

export const GARDEN = lines(
  ...SHARED,
  'talk = Conversation("Talk", [asks, waiting, regions, comments])',
  'waiting = Proposals("asks")',
);

export const GARDEN_WITHOUT_ASKS = lines(
  ...SHARED,
  'talk = Conversation("Talk", [asks, regions, comments])',
);

export const HEAD_ALONE = 'root = Stack("stack", [Head([])])';
