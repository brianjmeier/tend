import { createContext, useContext, type ReactNode } from "react"

import { Icon } from "../../../kit/src/icons"
import type { SessionOpening } from "../../../kit/src/index"
import type { TendBoardSession } from "../../../protocol/src/client"
import { linkOpeningOf } from "../sheet/link-open"

export type ChatSessionRefs = {
  readonly find: (word: string) => TendBoardSession | undefined
  readonly open: (id: string, how: SessionOpening) => void
}

const ChatSessionRefsContext = createContext<ChatSessionRefs | undefined>(undefined)
export const ChatSessionRefsProvider = ChatSessionRefsContext.Provider
export const useChatSessionRefs = (): ChatSessionRefs | undefined => useContext(ChatSessionRefsContext)

export const chatSessionRefsOf = (
  sessions: ReadonlyMap<string, TendBoardSession>,
  open: (id: string, how: SessionOpening) => void,
): ChatSessionRefs => {
  const byWord = new Map<string, TendBoardSession>()
  for (const session of sessions.values()) {
    byWord.set(session.id, session)
    byWord.set(session.callsign, session)
  }
  return { find: (word) => byWord.get(word), open }
}

const REFERENCE = /(?<![\w-])(?:sess-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*|[A-Za-z][a-z]*(?:-[A-Za-z][a-z]*)?(?:-\d+)?)(?![\w-])/g
const SECOND_WORD = / [A-Z][a-z]+(?![\w-])/y
const LAP = / \d+(?![\w-])/y

const tailAt = (text: string, from: number, shape: RegExp): string => {
  shape.lastIndex = from
  return shape.exec(text)?.[0] ?? ""
}

const namesAt = (text: string, word: string, from: number): readonly string[] => {
  const second = tailAt(text, from + word.length, SECOND_WORD)
  const lap = second === "" ? "" : tailAt(text, from + word.length + second.length, LAP)
  return [...new Set([`${word}${second}${lap}`, `${word}${second}`, word])]
}

export const SessionChip = ({ session, refs }: { readonly session: TendBoardSession; readonly refs: ChatSessionRefs }): ReactNode => (
  <button
    type="button"
    data-session-ref={session.id}
    title={session.callsign}
    className="inline-flex max-w-[240px] cursor-pointer items-center gap-[4px] rounded-[5px] border-0 bg-accent-wash py-px pl-[5px] pr-[7px] align-baseline text-[0.9em] leading-[1.4] text-accent-text hover:underline"
    onClick={(event) => refs.open(session.id, linkOpeningOf(event))}
  >
    <Icon name="users" size={11} />
    <span className="truncate">{session.displayName.length > 0 ? session.displayName : session.callsign}</span>
  </button>
)

/** Plain words with every callsign or session id the board knows drawn as
 *  the session it names, the longest name that starts at a word first; a
 *  word nobody is called by stays a word. */
export const withSessionChips = (text: string, keyPrefix: string, refs: ChatSessionRefs | undefined): ReactNode[] => {
  if (refs === undefined) return [text]
  const nodes: ReactNode[] = []
  let last = 0
  let count = 0
  for (const match of text.matchAll(REFERENCE)) {
    const name = match.index < last ? undefined : namesAt(text, match[0], match.index).find((each) => refs.find(each) !== undefined)
    if (name !== undefined) {
      if (match.index > last) nodes.push(text.slice(last, match.index))
      nodes.push(<SessionChip key={`${keyPrefix}-s${(count += 1)}`} session={refs.find(name)!} refs={refs} />)
      last = match.index + name.length
    }
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}
