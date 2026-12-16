import { useState } from "react"

import { accountNamed, type RunsOn, type SwitchWhy, type TranscriptRow } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"
import { ProgramMark } from "../kit/program-mark"
import { Tip } from "../kit/tip"
import type { ProgramOf } from "./rows"
import { instantWords, useSeen, type Seen } from "./turn-time"

type Switched = Extract<TranscriptRow, { readonly kind: "switched" }>

type Sides = { readonly from: string; readonly to: string; readonly back: string; readonly until: string }

const MOVED = "so this conversation moved to"

const WHY: Readonly<Record<SwitchWhy, (sides: Sides) => string>> = {
  spent: ({ from, to, until }) => `${from}'s usage is used up${until}, ${MOVED} ${to}.`,
  "spend-limit": ({ from, to, until }) => `${from}'s spend limit is used up${until}, ${MOVED} ${to}.`,
  "rate-limited": ({ from, to, until }) => `${from} is rate limited${until}, ${MOVED} ${to}.`,
  overloaded: ({ from, to }) => `${from} is overloaded, ${MOVED} ${to}.`,
  "server-error": ({ from, to }) => `${from} answered with a server error, ${MOVED} ${to}.`,
  "signed-out": ({ from, to }) => `${from} is signed out, ${MOVED} ${to}.`,
  "content-refused": ({ from, to }) => `${from} refused the request, ${MOVED} ${to}.`,
  warned: ({ from, to, until }) => `${from} is nearly out of usage${until}, ${MOVED} ${to}.`,
  returned: ({ to }) => `The refusal is behind it, so this conversation is back on ${to}.`,
  freed: ({ back, to }) => `${back} is free again, so this conversation is back on ${to}.`,
  pinned: ({ to }) => `Its pin changed, ${MOVED} ${to}.`,
}

const OWN_SPEAKERS: readonly SwitchWhy[] = ["overloaded", "server-error", "content-refused"]

const programShown = (on: RunsOn, programOf: ProgramOf): string => programOf(on.program)?.shown ?? on.program

const accountOn = (on: RunsOn): string | null => (on.credential === null ? null : accountNamed(on.credential))

const whereTo = (row: Switched, programOf: ProgramOf): string => {
  if (row.from.program !== row.to.program) return programShown(row.to, programOf)
  return accountOn(row.to) ?? row.to.modelShown ?? programShown(row.to, programOf)
}

export const movedWords = (row: Switched, programOf: ProgramOf, seen: Seen): string => {
  if (row.why === null) return row.caveats.join(" ")
  const speaker = OWN_SPEAKERS.includes(row.why) ? null : accountOn(row.from)
  return WHY[row.why]({
    from: speaker ?? programShown(row.from, programOf),
    to: whereTo(row, programOf),
    back: accountOn(row.to) ?? programShown(row.to, programOf),
    until: row.frees === null ? "" : ` until ${instantWords(Date.parse(row.frees), seen.now, seen.viewer)}`,
  })
}

function Side({ on, programOf }: { readonly on: RunsOn; readonly programOf: ProgramOf }) {
  const kept = programOf(on.program)
  const shown = kept?.shown ?? on.program
  return (
    <span className="inline-flex items-center gap-[5px] whitespace-nowrap" data-route-said="">
      <Tip text={shown} detail={null} keys={null}>
        <span role="img" aria-label={shown} className="flex">
          <ProgramMark kind={kept?.kind ?? null} size={12} />
        </span>
      </Tip>
      <span className="font-medium text-ink">{on.modelShown ?? shown}</span>
    </span>
  )
}

export function Moved({ row, programOf }: { readonly row: Switched; readonly programOf: ProgramOf }) {
  const seen = useSeen()
  const [open, setOpen] = useState(false)
  const details = row.handed !== null || row.said !== null
  return (
    <div className="my-2 flex flex-col gap-[2px] text-meta" data-note="switch">
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2" data-switch-routes="">
        <span className="flex text-faint">
          <Icon name="swap" size={12} />
        </span>
        <Side on={row.from} programOf={programOf} />
        <span className="flex text-faint" aria-label="to">
          <Icon name="right" size={11} />
        </span>
        <Side on={row.to} programOf={programOf} />
      </p>
      <p className="m-0 pl-5 text-muted [overflow-wrap:anywhere]" data-switch-why="">
        {movedWords(row, programOf, seen)}
        {details ? (
          <>
            {" "}
            <button type="button" aria-expanded={open} onClick={() => setOpen((held) => !held)} className={cx("inline-flex cursor-pointer items-center gap-[3px] rounded-chip border-0 bg-transparent p-0 align-baseline text-meta text-faint hover:text-ink touch:min-h-11", FOCUS_RING)}>
              <Icon name={open ? "chevron_d" : "chevron_r"} size={10} />
              Details
            </button>
          </>
        ) : null}
      </p>
      {open && details ? (
        <div className="ml-5 mt-1 flex flex-col gap-1 rounded-chip bg-turn px-2 py-1 text-muted" data-switch-details="">
          {row.handed === null ? null : <p className="m-0 [overflow-wrap:anywhere]">{row.handed}</p>}
          {row.said === null ? null : (
            <p className="m-0 whitespace-pre-wrap font-mono text-fact [overflow-wrap:anywhere]" data-switch-said="">
              <span className="font-sans text-faint">{programShown(row.from, programOf)} said: </span>
              {row.said}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}
