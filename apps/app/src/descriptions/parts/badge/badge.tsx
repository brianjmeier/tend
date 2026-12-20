import {
  Badge,
  TONES,
} from "../../../../../../packages/kit/src/parts/badge/badge";
import { chipLook } from "./chip";
import { drawn } from "../drawing";

export function BadgeChip({
  words,
  tone,
}: {
  readonly words: string;
  readonly tone: (typeof TONES)[number];
}) {
  return <span className={chipLook(tone)}>{words}</span>;
}

export const DrawnBadge = drawn(Badge, ({ props }) => (
  <BadgeChip words={props.words} tone={props.tone} />
));
