import { Text } from "../../../../../../packages/kit/src/parts/text/text"
import { drawn } from "../drawing"

export const DrawnText = drawn(Text, ({ props }) => <p className="m-0 text-prose text-ink">{props.words}</p>)
