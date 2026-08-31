/**
 * Home on the phone: the board as one column of context rows (canvas
 * "Tend Mobile" · Main). Each row prints what the desktop's tab and tile
 * row print — the fire, the name, the count, the frame, where the context
 * is held — and what its cards would stamp, gathered: running, needs you,
 * how many rest. A tap opens the context; nothing else lives here.
 */

import { ChevronRight } from "lucide-react"

import type { TendBoardContext, TendBoardMachinePin } from "./client"
import { isUnreachable } from "./board-sizing"
import { SessionStatusGlyph } from "./session-status"
import { attentionToneOf, Chip, frameTone } from "./tend-ui"

/** What a row stamps, read off the sessions the way the cards read them
 *  (`SessionState`): waiting summons, running keeps the green, the rest
 *  counts as resting. */
export const rowStampsOf = (
  context: TendBoardContext,
): {
  readonly running: boolean
  readonly needsYou: boolean
  readonly resting: number
} => {
  let running = false
  let needsYou = false
  let resting = 0
  for (const session of context.sessions) {
    if (!session.alive) {
      resting += 1
      continue
    }
    if (session.conversation?.status === "waiting") needsYou = true
    else if (session.conversation === undefined || session.conversation.status === "running") {
      running = true
    }
  }
  return { running, needsYou, resting }
}

export function PhoneHome({
  contexts,
  machinePins,
  onOpen,
  current,
}: {
  readonly contexts: readonly TendBoardContext[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  readonly onOpen: (contextId: string) => void
  /** The tablet: the row standing open beside the list. */
  readonly current?: string
}) {
  return (
    <div
      className="flex flex-col gap-2.5 px-3 pt-3 pb-4"
      role="list"
      aria-label="Contexts"
      data-phone-home
    >
      {contexts.map((context) => {
        const fire = attentionToneOf(context)
        const stamps = rowStampsOf(context)
        const pin = machinePins.get(context.id)
        const unreachable = isUnreachable(context)
        const count = context.sessions.length
        return (
          <button
            type="button"
            role="listitem"
            className={`context-region min-w-0! flex-none! gap-2 text-left cursor-pointer${
              context.id === current ? " border-accent-line!" : ""
            }`}
            data-phone-context-id={context.id}
            aria-current={context.id === current ? "true" : undefined}
            key={context.id}
            aria-label={`Open ${context.title}`}
            onClick={() => onOpen(context.id)}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              {fire === undefined ? null : (
                <span
                  className={`tend-fire tend-fire--${fire}`}
                  aria-hidden="true"
                />
              )}
              <span className="type-region-title min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                {context.title}
              </span>
              {count === 0 ? null : (
                <span className="context-region__count">
                  {count} {count === 1 ? "session" : "sessions"}
                </span>
              )}
              <span className="ml-auto inline-flex flex-none items-center gap-1.5">
                {context.pendingVersion === null ? null : (
                  <Chip tone="warning">pending</Chip>
                )}
                {context.frame === null ? null : (
                  <Chip tone={frameTone[context.frame.kind]}>{context.frame.kind}</Chip>
                )}
                {pin === undefined ? null : (
                  <span
                    className={`tend-chip tend-chip--neutral${
                      unreachable ? " machine-pin__machine--unreachable" : ""
                    }`}
                  >
                    {pin.pinned}
                  </span>
                )}
                <ChevronRight
                  className="text-muted"
                  size={14}
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </span>
            </span>
            {stamps.running || stamps.needsYou || stamps.resting > 0 ? (
              <span className="flex items-center gap-1.5">
                {stamps.running ? (
                  <SessionStatusGlyph status="running" />
                ) : null}
                {stamps.needsYou ? (
                  <span className="session-card__liveness session-card__liveness--needs-you">
                    needs you
                  </span>
                ) : null}
                {stamps.resting === 0 ? null : (
                  <span className="session-card__liveness ml-auto">
                    {stamps.resting} resting
                  </span>
                )}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
