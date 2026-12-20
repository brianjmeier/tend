import { useState } from "react";

import type { IconName } from "./icons";
import { Confirm } from "./confirm";
import { FIELD } from "./field";
import { TYPED, type PressKind } from "./primitives";

export type WordsAsked = {
  readonly title: string;
  readonly label: string;
  readonly verb: string;
  readonly icon: IconName;
  readonly press: Extract<PressKind, "primary" | "danger">;
};

export function WordsDialog({
  asked,
  onSend,
  onCancel,
}: {
  readonly asked: WordsAsked;
  readonly onSend: (words: string) => void;
  readonly onCancel: () => void;
}) {
  const [words, setWords] = useState("");
  return (
    <Confirm
      title={asked.title}
      verb={asked.verb}
      icon={asked.icon}
      press={asked.press}
      onConfirm={words.trim() === "" ? null : () => onSend(words)}
      onCancel={onCancel}
    >
      <label className="mt-2 flex flex-col gap-1 text-meta">
        {asked.label}
        <input
          {...TYPED}
          value={words}
          className={FIELD}
          onChange={(event) => setWords(event.target.value)}
        />
      </label>
    </Confirm>
  );
}
