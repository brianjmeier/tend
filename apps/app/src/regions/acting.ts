import { createContext } from "react"

import type { Acts } from "../../../../packages/view/src/index"

export const Acting = createContext<Acts>(() => {})
