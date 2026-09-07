import { lazy, Suspense, type ComponentProps } from "react"
import type { BoardCanvas as CanvasComponent } from "./BoardCanvas"
import { Wait } from "../../../kit/src/loader"

const Canvas = lazy(async () => ({ default: (await import("./BoardCanvas")).BoardCanvas }))

/** The board's own wait while its code loads (UX-10, TDA-29, Loaders row
 *  14): the M leaf and the words. The fallback unmounts the instant the
 *  canvas is ready, so there is nothing here to settle — the leaf simply
 *  goes. */
function BoardWait() {
  return (
    <p className="m-0 flex items-center px-4 py-3 text-row-title text-muted">
      <Wait busy size="md">
        Loading board…
      </Wait>
    </p>
  )
}

/** Loading a board leaves the surrounding navigation and conversation usable. */
export function BoardCanvas(props: ComponentProps<typeof CanvasComponent>) {
  return <Suspense fallback={<BoardWait />}>
    <Canvas {...props} />
  </Suspense>
}
