import { Title } from "../../../../../../packages/kit/src/parts/title/title"
import { drawn } from "../drawing"

export const DrawnTitle = drawn(Title, ({ props }) => <h2 className="m-0 text-page-heading font-semibold text-ink">{props.words}</h2>)
