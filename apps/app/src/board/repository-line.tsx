import { useContext, useState } from "react"

import { REPOSITORY } from "../../../../packages/protocol/src/index"
import type { RepositoryLine as Line } from "../../../../packages/view/src/repository"
import { cx } from "../kit/icons"
import { Press } from "../kit/primitives"
import { NOTICE_LOOK, noticeRole, type Notice } from "../kit/refusal"
import { toldOf } from "../outcome"
import { PressCallContext } from "../regions/press"
import { FolderPicker, foldersOfGarden } from "../kit/folder-picker"

export function RepositoryPresses({ line }: { readonly line: Line }) {
  const call = useContext(PressCallContext)
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  if (call === null) return null
  const write = async (value: string | null): Promise<void> => {
    setNotice(null)
    setNotice(toldOf(await call("settings.write", { tendy: line.garden, id: REPOSITORY, path: [], value }), "The repository"))
  }
  return (
    <>
      {line.back === null ? null : (
        <Press kind="ghost" icon="undo" onClick={() => void write(null)}>
          {line.back}
        </Press>
      )}
      <Press kind="quiet" icon="folder" onClick={() => setPicking(true)}>
        {line.press}
      </Press>
      {notice === null ? null : (
        <p role={noticeRole(notice.tone)} data-tone={notice.tone} className={cx("m-0 basis-full break-words text-meta", NOTICE_LOOK[notice.tone])}>
          {notice.words}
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
    </>
  )
}

export function RepositoryLine({ line }: { readonly line: Line }) {
  const call = useContext(PressCallContext)
  if (call === null) return null
  return (
    <div className="mx-2 mt-2 flex flex-none flex-wrap items-center gap-x-2 gap-y-1 rounded-pane border border-line bg-card py-[6px] pl-4 pr-[6px]" data-repository-line={line.garden}>
      <span className="flex-none text-meta text-muted">Repository</span>
      <span data-repository-shown="" title={line.shown} className={cx("min-w-0 text-meta [overflow-wrap:anywhere]", line.value === "" ? "text-faint" : "font-mono text-ink")}>
        {line.shown}
      </span>
      {line.from === null ? null : <span className="flex-none text-meta text-faint">{line.from}</span>}
      <span className="flex-1" />
      <RepositoryPresses line={line} />
    </div>
  )
}
