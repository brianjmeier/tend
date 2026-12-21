import { KIT_LANGUAGE } from "../../../../packages/kit/src/kit";
import { lines } from "../../../../packages/kit/src/part";

const COMMENTS = 'Comments("right")';

const ASKS = 'Asks("inside")';

const WAITING = 'Proposals("asks")';

const rootOf = (part: string) => KIT_LANGUAGE.parse(`root = ${part}`).root;

export const COMMENTS_ON_OLDER_BOARDS = rootOf(COMMENTS);

export const WAITING_ON_YOU = [rootOf(ASKS), rootOf(WAITING)];

const SHARED = [
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  `asks = ${ASKS}`,
  "regions = Regions()",
  `comments = ${COMMENTS}`,
];

export const GARDEN = lines(
  ...SHARED,
  'talk = Conversation("Talk", [asks, waiting, regions, comments])',
  `waiting = ${WAITING}`,
);

export const GARDEN_WITHOUT_ASKS = lines(
  ...SHARED,
  'talk = Conversation("Talk", [asks, regions, comments])',
);

export const HEAD_ALONE = 'root = Stack("stack", [Head([])])';
