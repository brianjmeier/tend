import type { ReactNode } from "react"

import { cx } from "../kit/icons"

export function TurnTime({ at, words, side }: { readonly at: string; readonly words: string; readonly side: "start" | "end" }) {
  return (
    <time dateTime={at} data-turn-time="" className={cx("mt-[6px] block select-none type-mono-fact text-faint opacity-70", side === "end" && "text-right")}>
      {words}
    </time>
  )
}

export function UserTurn({ queued, children }: { readonly queued: boolean; readonly children: ReactNode }) {
  return (
    <div className="group mb-[10px] mt-[6px] flex min-w-0 items-start justify-end gap-1" data-queued={queued ? "queue" : undefined}>
      <div className="flex min-w-0 max-w-[88%] flex-col items-end">
        <div className="max-w-full rounded-pane bg-turn px-3 py-2 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch">{children}</div>
        {queued ? (
          <span className="mt-[3px] pr-1 text-meta text-faint" data-queued-caption="">
            Queued…
          </span>
        ) : null}
      </div>
    </div>
  )
}
