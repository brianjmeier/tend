import type { ReactNode } from "react"

import { askerWords } from "../../../../packages/view/src/asks"
import type { Act, AskView, LookShows } from "../../../../packages/view/src/index"
import type { HeldDrawing } from "./answering"
import { AskCard, ShowPress } from "./ask-card"
import { Sprite } from "../face/sprite"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, pressClass } from "../kit/primitives"
import { RoleChip } from "../kit/role-chip"
import { OutsideLink } from "../transcript/outside-link"
import { LiveText } from "../transcript/live-words"
import { NO_TENDY_REFS } from "../transcript/tendy-refs"
import { useWords } from "../transcript/words-context"

const FACT = "font-mono text-fact text-muted"

type Acting = (act: Act) => Promise<void> | void

function CopyPath({ path }: { readonly path: string }) {
  const { copy } = useWords()
  return (
    <button type="button" title={`Copy ${path}`} className={pressClass("quiet")} onClick={() => void copy(path)}>
      <Icon name="copy" size={14} />
      Copy path
    </button>
  )
}

function Shows({ shows, asker, onAct }: { readonly shows: LookShows; readonly asker: string; readonly onAct: Acting }) {
  if (shows.kind === "page") return <ShowPress shown={shows.page} asker={asker} onAct={onAct} />
  if (shows.kind === "link")
    return (
      <OutsideLink href={shows.url} className={pressClass("quiet")}>
        <Icon name="external" size={14} />
        Open link
      </OutsideLink>
    )
  if (shows.kind === "file") return <CopyPath path={shows.path} />
  return null
}

function FileLine({ shows }: { readonly shows: LookShows }) {
  if (shows.kind !== "file") return null
  return <p className={cx(FACT, "m-0 mt-1 [overflow-wrap:anywhere]")}>{shows.path}</p>
}

export function LookCard({ ask, onAct, opens }: CallCardProps) {
  if (ask.wants.kind !== "look") return null
  const { shows } = ask.wants
  const who = ask.who
  return (
    <article data-look={ask.key} tabIndex={0} aria-label={`${askerWords(who.name)} you to look: ${ask.title}`} className={cx("grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 rounded-press py-3 first:pt-1 last:pb-1 touch:grid-cols-[minmax(0,1fr)] touch:[&>[data-sprite]]:hidden", FOCUS_RING)}>
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex min-h-[18px] min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted">
          <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{who.name}</span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{who.garden}</span>
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <p className="m-0 mt-1 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
          <LiveText text={ask.title} keyPrefix="title" tendies={NO_TENDY_REFS} />
        </p>
        {ask.why === null ? null : (
          <p data-look-why="" className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]">
            <LiveText text={ask.why} keyPrefix="why" tendies={NO_TENDY_REFS} />
          </p>
        )}
        <FileLine shows={shows} />
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
          <Shows shows={shows} asker={who.name} onAct={onAct} />
          <button type="button" title={ask.clear.says} aria-label={ask.clear.says} className={pressClass("ghost")} onClick={() => void onAct(ask.clear.act)}>
            <Icon name="check" size={14} />
            Seen
          </button>
          {opens ? (
            <button type="button" aria-label={`Open ${who.name}`} className={cx(pressClass("ghost"), "ml-auto")} onClick={() => void onAct(ask.open)}>
              <Icon name="external" size={14} />
              Open
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}

export type CallCardProps = { readonly ask: AskView; readonly onAct: Acting; readonly opens: boolean; readonly rows: HeldDrawing | null }

const CALL_CARDS: { readonly [K in AskView["wants"]["kind"]]: (props: CallCardProps) => ReactNode } = {
  answer: AskCard,
  secret: AskCard,
  signIn: AskCard,
  trouble: AskCard,
  look: LookCard,
}

export function CallCard(props: CallCardProps) {
  const Card = CALL_CARDS[props.ask.wants.kind]
  return <Card {...props} />
}

export const COUNTED_AS: { readonly [K in AskView["wants"]["kind"]]: string } = {
  answer: "waiting on you",
  secret: "waiting on you",
  signIn: "waiting on you",
  trouble: "waiting on you",
  look: "to look at",
}
