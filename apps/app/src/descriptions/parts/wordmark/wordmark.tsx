import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark";
import { Mark } from "../../../kit/wordmark";
import { drawn } from "../drawing";

export const DrawnWordmark = drawn(Wordmark, ({ props }) => (
  <Mark {...props} />
));
