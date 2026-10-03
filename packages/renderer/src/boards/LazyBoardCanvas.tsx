import { lazy, Suspense, type ComponentProps } from "react"
import type { BoardCanvas as CanvasComponent } from "./BoardCanvas"
import { Wait } from "../../../kit/src/loader"

const Canvas = lazy(async () => ({ default: (await import("./BoardCanvas")).BoardCanvas }))

function BoardWait() {
  return (
    <p className="m-0 flex items-center px-4 py-3 text-row-title text-muted">
      <Wait busy size="md">
        Loading board…
      </Wait>
    </p>
  )
}

export function BoardCanvas(props: ComponentProps<typeof CanvasComponent>) {
  return <Suspense fallback={<BoardWait />}>
    <Canvas {...props} />
  </Suspense>
}
