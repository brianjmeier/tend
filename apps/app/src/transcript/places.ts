import { createContext } from "react"

import type { PageId, ThreadAbout } from "../../../../packages/protocol/src/index"

export type Places = { readonly shows: (page: PageId) => boolean; readonly named: (page: PageId) => string; readonly open: (thread: ThreadAbout) => void }

export const PlacesContext = createContext<Places | null>(null)
