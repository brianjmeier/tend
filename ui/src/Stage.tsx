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
 */

import type { TendAppearance } from "./appearance"
import type { TendBoardSession, TendClientPort } from "./client"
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
  return (
    <section
      className="stage"
      aria-label={`${
        session.displayName.length > 0 ? session.displayName : session.id
      } on stage`}
    >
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
