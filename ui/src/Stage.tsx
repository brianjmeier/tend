/**
 * The stage: the opened thing at working size.
 *
 * Focus mode's right-hand side — the same session card the Board draws in
 * miniature, grown to reading size by the stage's own styling, with the
 * live terminal mounted under it and the mailbox beside the actions. The
 * card is the very component the rail renders, which is what lets the open
 * gesture be a morph instead of a swap: one species of card, two sizes.
 *
 * The stage is the shell's furniture, like the app bar — it is not a kit
 * export and no authored view renders here. Kit components inside it reach
 * the runtime the shell provides around this component, so mail, actions,
 * and the drag all speak the same affordances the Board speaks.
 *
 * A selection whose session has left the snapshot still holds the stage —
 * exiting on the session's behalf would yank the person out of a fold they
 * chose. The stage says what happened and the rail stays live beside it.
 */

import { PictureInPicture2 } from "lucide-react"

import type { TendAppearance } from "./appearance"
import type { TendBoardSession, TendClientPort } from "./client"
import { TerminalAttachmentPanel } from "./TerminalAttachmentPanel"
import { SessionCard, SessionMail } from "./tend-ui"

export function Stage({
  client,
  appearance,
  session,
  visible,
  onPopOut,
}: {
  readonly client: TendClientPort
  readonly appearance: TendAppearance
  /** Absent when the focused session left the snapshot mid-focus. */
  readonly session: TendBoardSession | undefined
  /** The main window's visibility: a hidden app suspends the stage's
   *  attachment the same way the floating windows suspend theirs, so a
   *  closed-but-running Tend never keeps a PTY mirrored to nothing. */
  readonly visible: boolean
  readonly onPopOut: (session: TendBoardSession) => void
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
      {/* One slim line above the terminal — the terminal is the main
          character here, so the head holds only the card strip (title,
          stamp, tone), the mailbox, and a quiet way to a window. Keyed like
          the terminal below: the card holds rename state and the mail its
          read cursor, and a rail switch that reused either would carry one
          session's half-typed name or read mark onto another. The stage
          element itself stays unkeyed so switching in the rail never
          replays its arrival. */}
      <div className="stage__head">
        <SessionCard key={session.id} session={session} />
        <div className="stage__tools">
          <SessionMail key={session.id} session={session} />
          <button
            className="icon-action"
            type="button"
            aria-label="Pop out"
            title="Pop out"
            onClick={() => onPopOut(session)}
          >
            <PictureInPicture2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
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
