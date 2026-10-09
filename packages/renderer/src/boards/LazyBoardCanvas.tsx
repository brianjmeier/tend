import { lazy, Suspense, useState, type ComponentProps } from "react"
import type { BoardCanvas as CanvasComponent } from "./BoardCanvas"
import { Wait } from "../../../kit/src/loader"

let readyCanvas: typeof CanvasComponent | undefined
let loading: Promise<{ default: typeof CanvasComponent }> | undefined
export const preloadBoardCanvas = () => loading ??= import("./BoardCanvas").then(module => {
  readyCanvas = module.BoardCanvas
  return { default: readyCanvas }
})
const Canvas = lazy(preloadBoardCanvas)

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
  const [CurrentCanvas] = useState(() => readyCanvas ?? Canvas)
  return <Suspense fallback={<BoardWait />}>
    <CurrentCanvas {...props} />
  </Suspense>
}
