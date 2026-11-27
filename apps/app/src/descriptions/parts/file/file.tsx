import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { FilePart } from "../../../../../../packages/kit/src/parts/file/file"
import { Icon } from "../../../kit/icons"
import { drawn } from "../drawing"
import { pressLook } from "../press/press"

function Filed({ path, size, says, look, keep }: z.infer<typeof FilePart.props>) {
  const trigger = useTriggerAction()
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
        <button type="button" aria-label={`Look at ${path}`} className={pressLook("plain")} onClick={() => void trigger("Look", undefined, look)}>
          <Icon name="read" size={14} />
          Look
        </button>
        <button type="button" aria-label={`Keep a copy of ${path}`} className={pressLook("ghost")} onClick={() => void trigger("Keep a copy", undefined, keep)}>
          <Icon name="download" size={14} />
          Keep a copy
        </button>
      </div>
    </div>
  )
}

export const DrawnFile = drawn(FilePart, ({ props }) => <Filed {...props} />)
