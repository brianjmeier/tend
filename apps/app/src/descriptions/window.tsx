import { createContext, useContext, type ReactNode } from "react"

import { CommentsContext, type Commenting } from "../comments/context"
import { DownloadsShelf, type DownloadsView } from "../files/downloads"
import { ReachContext, type GardenReach } from "../kit/offered"
import { TimersContext, type Timers } from "../kit/timers"
import { PagesContext } from "../pages/context"
import type { PageBook } from "../pages/book"
import { WordsContext, type Words } from "../transcript/markdown"
import { ScrollContext, type Scroll } from "../transcript/scroll"
import { VisibilityContext, type Visibility } from "../transcript/visibility"
import { StartNotesContext, type StartNotes } from "./starts"

export type WindowPorts = {
  readonly granted: GardenReach
  readonly timers: Timers
  readonly words: Words
  readonly comments: Commenting
  readonly downloads: DownloadsView | null
  readonly scroll: Scroll
  readonly visibility: Visibility
  readonly pages: PageBook
  readonly startNotes: StartNotes
}

const Windowed = createContext<WindowPorts | null>(null)

export function WindowGiven({ window, children }: { readonly window: WindowPorts; readonly children: ReactNode }) {
  return (
    <Windowed.Provider value={window}>
      <ReachContext.Provider value={window.granted}>
        <TimersContext.Provider value={window.timers}>
          <WordsContext.Provider value={window.words}>
            <CommentsContext.Provider value={window.comments}>
              <DownloadsShelf.Provider value={window.downloads}>
                <ScrollContext.Provider value={window.scroll}>
                  <VisibilityContext.Provider value={window.visibility}>
                    <PagesContext.Provider value={window.pages}>
                      <StartNotesContext.Provider value={window.startNotes}>{children}</StartNotesContext.Provider>
                    </PagesContext.Provider>
                  </VisibilityContext.Provider>
                </ScrollContext.Provider>
              </DownloadsShelf.Provider>
            </CommentsContext.Provider>
          </WordsContext.Provider>
        </TimersContext.Provider>
      </ReachContext.Provider>
    </Windowed.Provider>
  )
}

export const useWindowPorts = (): WindowPorts => {
  const window = useContext(Windowed)
  if (window === null) throw new Error("What this window gives a description is handed in where the description is drawn.")
  return window
}
