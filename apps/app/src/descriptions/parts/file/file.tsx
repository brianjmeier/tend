import { FilePart } from "../../../../../../packages/kit/src/parts/file/file"
import { Icon } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"

function Filed({ path, size, says, look, keep, press }: PropsOf<typeof FilePart> & { readonly press: Pressing }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-card border border-line bg-card px-3 py-2.5">
      <span className="flex-none text-muted">
        <Icon name="file" size={16} />
      </span>
      <div className="flex min-w-0 flex-[1_1_200px] flex-col">
        <b className="break-all font-mono text-meta font-semibold text-ink">{path}</b>
        <span className="text-meta text-muted">{`${size} · ${says}`}</span>
      </div>
      <div className="flex flex-none items-center gap-2">
        <PressButton look="plain" glyph="read" word="Look" aria-label={`Look at ${path}`} onPress={press(look)} />
        <PressButton look="ghost" glyph="download" word="Keep a copy" aria-label={`Keep a copy of ${path}`} onPress={press(keep)} />
      </div>
    </div>
  )
}

export const DrawnFile = drawn(FilePart, ({ props, press }) => <Filed {...props} press={press} />)
