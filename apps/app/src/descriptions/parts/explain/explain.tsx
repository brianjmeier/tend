import { Explain } from "../../../../../../packages/kit/src/parts/explain/explain"
import { Trouble } from "../../could-not-draw"
import { drawn } from "../drawing"

export const DrawnExplain = drawn(Explain, () => <Trouble words="An Explain is not drawn yet" />)
