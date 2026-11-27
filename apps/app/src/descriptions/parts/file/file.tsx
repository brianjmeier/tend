import { FilePart } from "../../../../../../packages/kit/src/parts/file/file"
import { Icon } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"

function Filed({ path, size, says, press }: Pick<PropsOf<typeof FilePart>, "path" | "size" | "says"> & { readonly press: Pressing<typeof FilePart.props> }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-card border border-line bg-card px-3 py-2.5">
      <span className="flex-none text-muted">
        <Icon name="file" size={16} />
      </span>
      <div className="flex min-w-0 flex-[1_1_200px] flex-col">
        <b className="break-all font-mono text-meta font-semibold text-ink">{path}</b>
        <span className="text-meta text-muted">{`${size} · ${says}`}</span>
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <PressButton look="plain" glyph="read" aria-label={`Look at ${path}`} tells={press("look")} />
        <PressButton look="ghost" glyph="download" aria-label={`Keep a copy of ${path}`} tells={press("keep")} />
      </div>
    </div>
  )
}

export const DrawnFile = drawn(FilePart, ({ props, press }) => <Filed path={props.path} size={props.size} says={props.says} press={press} />)
