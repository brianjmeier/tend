import type { ReactNode } from "react"
import { createRoot, type Container, type Root } from "react-dom/client"
import { TimersContext, hostTimers, type KitTimers } from "../../../kit/src/clock"
import { ClockContext, makeMinuteClock, MINUTE_MS, type Clock } from "../shell/clock"
import { IdsContext, mintId } from "./ids"
import { CommentOutboxesProvider } from "../boards/comment-outboxes"
import { browserClipboard, ClipboardContext, type Clipboard } from "./clipboard"

export type RendererIO = {
  readonly timers: KitTimers
  readonly clock: Clock
  readonly mintId: () => string
  readonly clipboard: Clipboard
}

export function RendererIOProvider({ io, children }: { readonly io: RendererIO; readonly children: ReactNode }) {
  return (
    <TimersContext.Provider value={io.timers}>
      <ClockContext.Provider value={io.clock}>
        <IdsContext.Provider value={io.mintId}>
          <ClipboardContext.Provider value={io.clipboard}>
            <CommentOutboxesProvider>{children}</CommentOutboxesProvider>
          </ClipboardContext.Provider>
        </IdsContext.Provider>
      </ClockContext.Provider>
    </TimersContext.Provider>
  )
}

export const browserRendererIO = (): RendererIO => ({
  timers: hostTimers,
  clock: makeMinuteClock({ timers: hostTimers, read: hostTimers.now, period: MINUTE_MS }),
  mintId,
  clipboard: browserClipboard(),
})

export const createRendererRoot = (container: Container, io: RendererIO): Root => {
  const root = createRoot(container)
  return {
    render: (children) => root.render(<RendererIOProvider io={io}>{children}</RendererIOProvider>),
    unmount: () => root.unmount(),
  }
}
