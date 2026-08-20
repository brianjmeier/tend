/**
 * The stage: the opened session's terminal, whole.
 *
 * Focus mode's right-hand side is the terminal and nothing else — the main
 * character of the fold, filling every pixel that is not the rail or the
 * app bar. The session's name prints small beside the app bar's way back;
 * operating the session (rename, archive, kill, mail) belongs to the
 * Board's cards. There is deliberately no chrome here to compete with the
 * screen a TUI is drawing.
 *
 * The stage is the shell's furniture, like the app bar — it is not a kit
 * export and no authored view renders here.
 *
 * A selection whose session has left the snapshot still holds the stage —
 * exiting on the session's behalf would yank the person out of a fold they
 * chose. The stage says what happened and the rail stays live beside it.
 *
 * A session that is present but resting — its agent finished, its terminal
 * closed — is not an error to apologize for: the stage offers Wake, which
 * revives it through the ordinary verb. The launch is replayed verbatim,
 * and a launch that pinned its conversation store resumes exactly where it
 * rested, so waking a reviewer is how a changed pull request gets its
 * second look without losing the first.
 */

import { useEffect, useState } from "react"

import type { TendAppearance } from "./appearance"
import type { TendBoardSession, TendClientPort } from "./client"
import { ChatPanel } from "./chat/ChatPanel"
import { TendLoader } from "./tend-ui"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"

export function Stage({
  client,
  appearance,
  session,
  visible,
}: {
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  /** Absent when the focused session left the snapshot mid-focus. */
  readonly session: TendBoardSession | undefined
  /** The main window's visibility: a hidden app suspends the stage's
   *  attachment the same way the floating windows suspend theirs, so a
   *  closed-but-running Tend never keeps a PTY mirrored to nothing. */
  readonly visible: boolean
}) {
  const [waking, setWaking] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  /* The snapshot answers the wake: alive flipping true retires the waiting
     state, and the terminal below attaches on the same render. Switching to
     another session retires it too — the wait belonged to the old one. */
  const sessionId = session?.id
  const alive = session?.alive === true
  useEffect(() => {
    setWaking(false)
    setRefusal(undefined)
  }, [sessionId, alive])

  if (session === undefined) {
    return (
      <section className="stage" aria-label="Stage">
        <p className="stage__empty" role="status">
          This session left the board — closed, archived, or gone with its
          context. The rail beside is still live; Esc returns to the Board.
        </p>
      </section>
    )
  }
  const name = session.displayName.length > 0 ? session.displayName : session.id
  /* A conversation session's stage is the chat, alive or resting — the
     panel itself offers wake-on-send, so the resting affordance below stays
     terminal-only. An rpc child has no TTY and there is deliberately no
     "Screen" toggle; the escape hatch is a sibling shell in the same cwd. */
  if (session.conversation !== undefined) {
    return (
      <section className="stage" aria-label={`${name} on stage`}>
        {/* Keyed on the session so switching focus opens the new session's
            stream instead of writing into the old one. */}
        <ChatPanel key={session.id} client={client} session={session} />
      </section>
    )
  }
  if (!session.alive) {
    return (
      <section className="stage" aria-label={`${name} on stage`}>
        <div className="stage__resting">
          <p className="stage__empty" role="status">
            This session is resting — its agent finished and the terminal
            closed. Wake it to pick the same conversation back up.
          </p>
          {waking ? (
            <TendLoader label="Waking…" />
          ) : (
            <button
              className="compact-action"
              type="button"
              onClick={() => {
                setWaking(true)
                setRefusal(undefined)
                client.sessions.revive(session.id).catch((error: unknown) => {
                  setWaking(false)
                  setRefusal(
                    error instanceof Error && error.message.length > 0
                      ? error.message
                      : "Tend could not wake this session. Try again.",
                  )
                })
              }}
            >
              Wake
            </button>
          )}
          {refusal === undefined ? null : (
            <p className="stage__refusal" role="alert">
              {refusal}
            </p>
          )}
        </div>
      </section>
    )
  }
  return (
    <section className="stage" aria-label={`${name} on stage`}>
      <div className="stage__terminal">
        {/* Keyed on the session so switching focus in the rail opens the
            new session's attachment instead of writing into the old one. */}
        <TerminalAttachmentPanel
          key={session.id}
          client={client}
          attachmentId={session.id}
          appearance={appearance}
          visible={visible}
          /* The panel prints its own closed state; the stage holds. */
          onTerminated={() => {}}
        />
      </div>
    </section>
  )
}
