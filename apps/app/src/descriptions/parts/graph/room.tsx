import type { ReactNode, Ref } from "react"
import { cx } from "../../../kit/icons"
import { useSizedBy } from "../drawing"
import type { Size } from "./layout"

export function DrawingRoom({ measure, marks, look, drawing, scale, children }: {
  readonly measure: Ref<HTMLDivElement>
  readonly marks: Readonly<Record<`data-${string}`, string>>
  readonly look: string
  readonly drawing: Size
  readonly scale: number
  readonly children: ReactNode
}) {
  const onCanvas = useSizedBy() === "what it holds"
  const shown = onCanvas ? 1 : scale
  return (
    <div ref={onCanvas ? undefined : measure} {...marks} data-scale={shown} className={cx(look, onCanvas ? "w-max" : "w-full min-w-0 overflow-x-auto")}>
      <div className="relative" style={{ width: drawing.width * shown, height: drawing.height * shown }}>
        <div className="absolute left-0 top-0 origin-top-left" style={{ width: drawing.width, height: drawing.height, transform: `scale(${shown})` }}>
          {children}
        </div>
      </div>
    </div>
  )
}
