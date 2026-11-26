import { createContext, useContext, useState } from "react"
import type { z } from "zod/v4"

import { Comment } from "../../../../../../packages/kit/src/parts/comment/comment"
import { FIELD } from "../../../kit/field"
import { cx, Icon } from "../../../kit/icons"
import { pressClass } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { useSet } from "../fields"

export const PinNumber = createContext<number | null>(null)

export const PIN = "grid size-5 flex-none place-items-center rounded-full bg-ink text-fact font-bold text-paper"

const YOU = "You"

type Turn = readonly [who: string, said: string]

const turnsIn = (thread: unknown): readonly Turn[] => (Comment.props.shape.thread.safeParse(thread).success ? (thread as readonly Turn[]) : [])

function Remarked({ about, thread, does }: z.infer<typeof Comment.props>) {
  const pin = useContext(PinNumber)
  const set = useSet(about, does)
  const [added, setAdded] = useState<readonly Turn[]>([])
  const [draft, setDraft] = useState("")
  const add = (): void => {
    const said = draft.trim()
    if (said === "") return
    set(said)
    setAdded([...added, [YOU, said]])
    setDraft("")
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-press bg-paper-deep px-3 py-2.5 text-ui">
      <p className="m-0 flex items-center gap-2 font-semibold text-ink">
        {pin === null ? null : <span className={PIN}>{pin}</span>}
        {about}
      </p>
      {[...turnsIn(thread), ...added].map(([who, said], at) => (
        <p key={at} className="m-0 break-words text-muted">
          <b className="mr-1.5 font-semibold text-ink">{who}</b>
          {said}
        </p>
      ))}
      <form
        className="mt-0.5 flex min-w-0 gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <input type="text" aria-label={`Add to ${about}`} placeholder="Add to this" value={draft} className={cx(FIELD, "flex-1")} onChange={(event) => setDraft(event.currentTarget.value)} />
        <button type="submit" className={pressClass("quiet")}>
          <Icon name="comment" size={14} />
          Add
        </button>
      </form>
    </div>
  )
}

export const DrawnComment = drawn(Comment, ({ props }) => <Remarked {...props} />)
