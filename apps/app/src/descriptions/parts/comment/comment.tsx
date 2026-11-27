import { createContext, useContext, useState } from "react"
import { Comment } from "../../../../../../packages/kit/src/parts/comment/comment"
import { FIELD } from "../../../kit/field"
import { cx } from "../../../kit/icons"
import { drawn, type PropsOf, type Setter } from "../drawing"
import { PressButton } from "../press/press"

export const PinNumber = createContext<number | null>(null)

export const PIN = "grid size-5 flex-none place-items-center rounded-full bg-ink text-fact font-bold text-paper"

const YOU = "You"

type Turn = readonly [who: string, said: string]

const turnsIn = (thread: unknown): readonly Turn[] => (Comment.props.shape.thread.safeParse(thread).success ? (thread as readonly Turn[]) : [])

function Remarked({ about, thread, set: setting }: Omit<PropsOf<typeof Comment>, "does"> & { readonly set: Setter<typeof Comment.props> }) {
  const pin = useContext(PinNumber)
  const told = setting("does")
  const set = told.set
  const on = JSON.stringify([about, thread])
  const [kept, setKept] = useState<{ readonly on: string; readonly turns: readonly Turn[] }>({ on, turns: [] })
  const added = kept.on === on ? kept.turns : []
  const [draft, setDraft] = useState("")
  const add = (): void => {
    const said = draft.trim()
    if (said === "") return
    set(said)
    setKept({ on, turns: [...added, [YOU, said]] })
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
        <PressButton look="plain" glyph="comment" submits={told} />
      </form>
    </div>
  )
}

export const DrawnComment = drawn(Comment, ({ props, set }) => <Remarked {...props} set={set} />)
