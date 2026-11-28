import { useState } from "react"

import type { RepositoryLine as Line } from "../../../../../packages/view/src/repository"
import { waitsWords } from "../../../../../packages/view/src/waiting"
import type { Presses, RepositoryAnswer } from "../acts"
import { cx } from "../../kit/icons"
import { Press } from "../../kit/primitives"
import { NOTICE_LOOK, noticeRole, type Notice } from "../../kit/refusal"
import { FolderPicker } from "../../kit/folder-picker"

const noticeOf = (answer: RepositoryAnswer): Notice | null => {
  if (answer.kind === "set") return null
  if (answer.kind === "waits") return { words: `${waitsWords("The repository", answer.machine)}.`, tone: "info" }
  if (answer.kind === "queued") return { words: `It waits for ${answer.waitsFor}.`, tone: "error" }
  return { words: answer.why, tone: "error" }
}

export function RepositoryPresses({ line, words, presses }: { readonly line: Line; readonly words: string; readonly presses: Presses }) {
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const write = async (value: string | null): Promise<void> => {
    setNotice(null)
    setNotice(noticeOf(await presses.ask({ kind: "setRepository", garden: line.garden, value })))
  }
  return (
    <>
      {line.back === null ? null : (
        <Press kind="ghost" icon="undo" onClick={() => void write(null)}>
          {line.back}
        </Press>
      )}
      <Press kind="quiet" icon="folder" onClick={() => setPicking(true)}>
        {words}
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
          place={{ kind: "on", where: line.where, browse: (at) => presses.ask({ kind: "browseFolders", garden: line.garden, at }) }}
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
