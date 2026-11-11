import { useEffect, useRef, useState } from "react"
import type { TendBoardSession, TendClientPort } from "../../../protocol/src/client"
import { useMintId } from "../platform/ids"
import { nextBoardName, startBoard } from "./board-commands"

const inFlight = new WeakMap<TendClientPort, Set<string>>()

export function useFirstBoard(client: TendClientPort, session: TendBoardSession | undefined): { readonly refusal: string | undefined; readonly dismiss: () => void } {
  const first = session?.conversation !== undefined && Object.keys(session.conversation.boards ?? {}).length === 0 ? session.id : undefined
  const started = useRef<string | undefined>(undefined)
  const mint = useMintId()
  const [refusal, setRefusal] = useState<string>()
  useEffect(() => {
    let held = inFlight.get(client)
    if (held === undefined) {
      held = new Set()
      inFlight.set(client, held)
    }
    if (first === undefined || started.current === first || held.has(first)) return
    started.current = first
    held.add(first)
    let active = true
    startBoard(client, first, mint, nextBoardName([])).done.catch((error: unknown) => {
      if (active) setRefusal(error instanceof Error && error.message.length > 0 ? error.message : "The board could not be started.")
    }).finally(() => held.delete(first))
    return () => { active = false }
  }, [first, client, mint])
  return { refusal, dismiss: () => setRefusal(undefined) }
}
