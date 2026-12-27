import { createContext, useContext, useSyncExternalStore } from "react";

import { Press } from "../kit/primitives";
import { Status, type StatusTone } from "../kit/status";
import { Suggestion } from "../kit/suggestion";
import { cx } from "../kit/icons";
import { useNamedHere } from "../settings/finding";
import { Note } from "../settings/note";
import { ROW, WRAPPED_LABEL } from "../settings/row";
import type { NotesStand, SystemNotes } from "./system-notes";

/** Null wherever macOS does not decide: a browser, Linux, a phone, a board's own window. */
export const SystemNotesGiven = createContext<SystemNotes | null>(null);

const OPEN = { label: "Open System Settings", icon: "arrow_ur" } as const;

const SAID: Readonly<
  Record<NotesStand, { readonly tone: StatusTone; readonly words: string }>
> = {
  allowed: { tone: "fine", words: "Allowed by macOS" },
  asking: { tone: "waits", words: "macOS is asking you" },
  blocked: { tone: "off", words: "Blocked by macOS" },
};

function BlockedCard({
  notes,
  still,
}: {
  readonly notes: SystemNotes;
  readonly still: boolean;
}) {
  const untold = useSyncExternalStore(notes.watch, notes.untold);
  if (!untold) return null;
  return (
    <div
      data-notes-blocked=""
      className="pointer-events-auto mr-3 max-w-[min(480px,calc(100%-24px))] self-end"
    >
      <Suggestion
        ms={null}
        head="macOS blocks Tend’s notifications"
        dismissLabel="Dismiss"
        still={still}
        action={{
          ...OPEN,
          onPress: () => {
            notes.told();
            void notes.openSettings();
          },
        }}
        onDismiss={notes.told}
      >
        {null}
      </Suggestion>
    </div>
  );
}

export function NotesBlocked({ still }: { readonly still: boolean }) {
  const notes = useContext(SystemNotesGiven);
  return notes === null ? null : <BlockedCard notes={notes} still={still} />;
}

const FINDS = ["Notifications", "Alerts"];

function Row({
  notes,
  stand,
}: {
  readonly notes: SystemNotes;
  readonly stand: NotesStand;
}) {
  const refused = useSyncExternalStore(notes.watch, notes.refused);
  useNamedHere(FINDS);
  const { tone, words } = SAID[stand];
  return (
    <div data-notes-row={stand} className="border-b border-line">
      <div className={cx(ROW, "flex-wrap border-b-0")}>
        <span className={WRAPPED_LABEL}>Notifications</span>
        <span className="flex flex-wrap items-center gap-2.5">
          <Status tone={tone} words={words} />
          <Press
            kind="quiet"
            icon={OPEN.icon}
            onClick={() => void notes.openSettings()}
          >
            {OPEN.label}
          </Press>
        </span>
      </div>
      {refused === null ? null : (
        <div className="row-inset">
          <Note notice={{ words: refused, tone: "error" }} />
        </div>
      )}
    </div>
  );
}

function KnownRow({ notes }: { readonly notes: SystemNotes }) {
  const stand = useSyncExternalStore(notes.watch, notes.stand);
  return stand === null ? null : <Row notes={notes} stand={stand} />;
}

export function NotificationsRow() {
  const notes = useContext(SystemNotesGiven);
  return notes === null ? null : <KnownRow notes={notes} />;
}
