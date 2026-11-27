import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark"
import { Icon } from "../../../kit/icons"
import { drawn } from "../drawing"

export const DrawnWordmark = drawn(Wordmark, ({ props }) => (
  <div data-wordmark="" className="flex min-w-0 items-center gap-2 px-2 py-1">
    <span aria-hidden="true" className="flex flex-none">
      <Icon name={props.glyph} size={18} />
    </span>
    <span className="type-wordmark min-w-0 leading-none [overflow-wrap:anywhere]">{props.words}</span>
  </div>
))
