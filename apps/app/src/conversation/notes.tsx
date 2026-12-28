import { isLongMessage } from "../../../../packages/protocol/src/index";
import { Icon, type IconName } from "../kit/icons";
import { pressClass, type PressKind } from "../kit/primitives";
import { noteText, type Note } from "../transcript/diff";
import { GlyphPress } from "../kit/glyph-press";

export const NOTES_OVER_BOUND =
  "These notes exceed the 16 KiB draft limit. Shorten the draft or remove a note; nothing was added.";

export const ANSWER_FIRST =
  "Answer the current question before adding notes to the draft.";

const sameNote = (a: Note, b: Note): boolean => noteText(a) === noteText(b);

export const noted = (notes: readonly Note[], note: Note): readonly Note[] =>
  notes.some((one) => sameNote(one, note)) ? notes : [...notes, note];

export const withoutNote = (
  notes: readonly Note[],
  at: number,
): readonly Note[] => notes.filter((_, index) => index !== at);

export type IntoDraft =
  | { readonly kind: "drafted"; readonly draft: string }
  | { readonly kind: "refused"; readonly why: string };

export const notesIntoDraft = (
  draft: string,
  notes: readonly Note[],
): IntoDraft => {
  const next = `${draft}${draft === "" ? "" : "\n\n"}${notes.map(noteText).join("\n\n")}`;
  return isLongMessage(next)
    ? { kind: "refused", why: NOTES_OVER_BOUND }
    : { kind: "drafted", draft: next };
};

const counted = (count: number): string =>
  `${count} ${count === 1 ? "note" : "notes"} · not sent`;

function NotesPress({
  kind,
  icon,
  disabled,
  onPress,
  children,
}: {
  readonly kind: PressKind;
  readonly icon: IconName;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      className={pressClass(kind)}
      disabled={disabled}
      onClick={onPress}
    >
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

export function HeldNotes({
  notes,
  waits,
  onRemove,
  onDiscard,
  onDraft,
}: {
  readonly notes: readonly Note[];
  readonly waits: string | null;
  readonly onRemove: (at: number) => void;
  readonly onDiscard: () => void;
  readonly onDraft: () => void;
}) {
  if (notes.length === 0) return null;
  return (
    <section
      aria-label="Notes"
      className="mt-2 grid gap-2 rounded-tab border border-line bg-surface p-3"
      data-notes=""
    >
      <div className="text-meta text-muted">{counted(notes.length)}</div>
      <ol className="m-0 grid max-h-64 list-none gap-2 overflow-y-auto p-0">
        {notes.map((note, index) => (
          <li
            key={`${index}-${noteText(note)}`}
            className="flex min-w-0 items-start gap-2"
          >
            <pre className="m-0 min-w-0 flex-1 whitespace-pre-wrap font-mono text-fact text-ink [overflow-wrap:anywhere]">
              {noteText(note)}
            </pre>
            <GlyphPress
              mark={null}
              glyph="x"
              words={`Remove note ${index + 1}`}
              keys={null}
              look="row"
              current={false}
              disabled={false}
              onPress={() => onRemove(index)}
            />
          </li>
        ))}
      </ol>
      {waits === null ? null : (
        <p role="status" className="m-0 text-meta text-muted">
          {waits}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <NotesPress
          kind="ghost"
          icon="trash"
          disabled={false}
          onPress={onDiscard}
        >
          Discard notes
        </NotesPress>
        <NotesPress
          kind="primary"
          icon="pencil"
          disabled={waits !== null}
          onPress={onDraft}
        >
          Add notes to draft
        </NotesPress>
      </div>
    </section>
  );
}
