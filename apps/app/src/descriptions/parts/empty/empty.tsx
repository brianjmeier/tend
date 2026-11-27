import { Empty } from "../../../../../../packages/kit/src/parts/empty/empty"
import { Icon } from "../../../kit/icons"
import { drawn } from "../drawing"

export const DrawnEmpty = drawn(Empty, ({ props }) => (
  <div className="flex min-w-0 flex-col items-center gap-1 rounded-card bg-turn px-5 py-11 text-center">
    <span className="mb-1.5 text-green">
      <Icon name="sprout" size={28} />
    </span>
    <h4 className="m-0 text-pane-title font-semibold text-ink">{props.title}</h4>
    <p className="m-0 max-w-[44ch] text-ui text-muted">{props.says}</p>
  </div>
))
