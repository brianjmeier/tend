import { useState, type KeyboardEvent } from "react";

import { useFieldDescription } from "./field-description";
import { cx } from "./icons";
import { GlyphPress } from "./glyph-press";
import { FOCUS_RING, Press } from "./primitives";

export function SecretEntry({
  label,
  onSave,
  onCancel,
}: {
  readonly label: string;
  readonly onSave: (words: string) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState("");
  const save = (): void => {
    const words = draft.trim();
    if (words === "") return;
    setDraft("");
    void onSave(words);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      save();
    }
  };
  return (
    <div className="flex items-center gap-2 pb-2" data-secret-entry="">
      <input
        type="password"
        aria-label={`${label} value`}
        aria-description={useFieldDescription()}
        autoComplete="off"
        autoFocus
        placeholder="Paste…"
        value={draft}
        className={cx(
          "h-7 min-w-0 flex-1 rounded-press border border-line-strong bg-card px-2 font-mono text-fact text-ink placeholder:font-sans placeholder:text-ui placeholder:text-faint touch:min-h-11",
          FOCUS_RING,
        )}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      <Press kind="primary" icon="check" onClick={save}>
        Keep
      </Press>
      <GlyphPress
        glyph="x"
        words="Cancel"
        keys="Esc"
        look="row"
        current={false}
        disabled={false}
        onPress={onCancel}
      />
    </div>
  );
}
