import { lazy, Suspense, type ComponentProps } from "react"
import type { BoardCanvas as CanvasComponent } from "./BoardCanvas"

const Canvas = lazy(async () => ({ default: (await import("./BoardCanvas")).BoardCanvas }))

/** Loading a board leaves the surrounding navigation and conversation usable. */
export function BoardCanvas(props: ComponentProps<typeof CanvasComponent>) {
  return <Suspense fallback={<p className="m-0 px-4 py-3 text-row-title text-muted" role="status">Loading board…</p>}>
    <Canvas {...props} />
  </Suspense>
}
