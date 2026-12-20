import { useState } from "react";

import { thrownWords } from "../../../../packages/world/src/index";
import { cx } from "./icons";
import { FOCUS_RING, Press, TYPED } from "./primitives";

const brokenJson = (text: string): string | null => {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    return `This is not JSON, so nothing was sent: ${thrownWords(error)}`;
  }
};

export function LongTextField({
  label,
  text,
  json,
  onText,
}: {
  readonly label: string;
  readonly text: string;
  readonly json: boolean;
  readonly onText: (text: string) => void;
}) {
  return (
    <textarea
      aria-label={label}
      {...TYPED}
      rows={4}
      className={cx(
        "w-full min-w-0 resize-y rounded-card border border-line-strong bg-card px-[10px] py-2 text-meta text-ink [overflow-wrap:anywhere]",
        json ? "font-mono" : "font-sans",
        FOCUS_RING,
      )}
      value={text}
      onChange={(event) => onText(event.currentTarget.value)}
    />
  );
}

export function LongText({
  label,
  value,
  json,
  onSave,
  onCancel,
}: {
  readonly label: string;
  readonly value: string;
  readonly json: boolean;
  readonly onSave: (text: string) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const text = draft ?? value;
  const save = (): void => {
    const broken = json ? brokenJson(text) : null;
    setWhy(broken);
    if (broken !== null) return;
    setDraft(null);
    if (text !== value) onSave(text);
  };
  const cancel = (): void => {
    setDraft(null);
    setWhy(null);
    onCancel();
  };
  return (
    <div
      data-long-text=""
      className="flex w-full min-w-0 flex-col items-start gap-2"
    >
      <LongTextField
        label={label}
        text={text}
        json={json}
        onText={(typed) => {
          setWhy(null);
          setDraft(typed);
        }}
      />
      {why === null ? null : (
        <p role="alert" className="m-0 break-words text-meta text-red">
          {why}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Press kind="primary" icon="check" onClick={save}>
          Save
        </Press>
        <Press kind="ghost" icon="x" onClick={cancel}>
          Cancel
        </Press>
      </div>
    </div>
  );
}
