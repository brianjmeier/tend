import { useContext, useState } from "react"

import { REPOSITORY } from "../../../../packages/protocol/src/index"
import type { RepositoryLine as Line } from "../../../../packages/view/src/repository"
import { cx } from "../kit/icons"
import { Press } from "../kit/primitives"
import { noticeOf } from "../outcome"
import { PressCallContext } from "../regions/press"
import { FolderPicker, foldersOfGarden } from "../settings/folder-picker"

export function RepositoryLine({ line }: { readonly line: Line }) {
  const call = useContext(PressCallContext)
  const [picking, setPicking] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  if (call === null) return null
  const write = async (value: string | null): Promise<void> => {
    setRefusal(null)
    setRefusal(noticeOf(await call("settings.write", { tendy: line.garden, id: REPOSITORY, path: [], value })))
  }
  return (
    <div className="mx-2 mt-2 flex flex-none flex-col gap-1 rounded-pane border border-line bg-card py-[6px] pl-4 pr-[6px]" data-repository-line={line.garden}>
      <div className="flex min-h-7 items-center gap-2 touch:flex-wrap">
        <span className="flex-none text-meta text-muted">Repository</span>
        <span data-repository-shown="" title={line.shown} className={cx("min-w-0 truncate font-mono text-meta", line.value === "" ? "text-faint" : "text-ink")}>
          {line.shown}
        </span>
        {line.from === null ? null : <span className="flex-none text-meta text-faint">{line.from}</span>}
        <span className="flex-1" />
        {line.back === null ? null : (
          <Press kind="ghost" icon="undo" onClick={() => void write(null)}>
            {line.back}
          </Press>
        )}
        <Press kind="quiet" icon="folder" onClick={() => setPicking(true)}>
          {line.press}
        </Press>
      </div>
      {refusal === null ? null : (
        <p role="alert" className="m-0 break-words text-meta text-red">
          {refusal}
        </p>
      )}
      {picking ? (
        <FolderPicker
          title={line.title}
          value={line.value}
          takes="repository"
          place={foldersOfGarden(call, line.garden, line.where)}
          onTake={(path) => {
            setPicking(false)
            if (path !== line.value || line.back === null) void write(path)
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </div>
  )
}
