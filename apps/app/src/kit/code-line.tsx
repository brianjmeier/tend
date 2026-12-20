import { useState } from "react";

import { cx } from "./icons";
import { Breakable, BREAKABLE_WORDS, Press } from "./primitives";

const COPIED = "Copied.";

const REFUSED = "The clipboard refused.";

type Said = { readonly kind: "copied" } | { readonly kind: "refused" } | null;

export function CodeLine({
  code,
  word,
  copy,
}: {
  readonly code: string;
  readonly word: string;
  readonly copy: (text: string) => Promise<void>;
}) {
  const [said, setSaid] = useState<Said>(null);
  const copied = (): void => {
    copy(code).then(
      () => setSaid({ kind: "copied" }),
      () => setSaid({ kind: "refused" }),
    );
  };
  return (
    <div
      data-code-line=""
      className="flex w-full min-w-0 max-w-full flex-col items-start gap-1.5"
    >
      <div className="flex w-full min-w-0 flex-wrap items-start gap-2 rounded-press border border-line bg-card py-1 pl-2 pr-1">
        <code
          className={cx(
            "min-w-0 flex-1 basis-[240px] select-all py-1 font-mono text-meta text-ink",
            BREAKABLE_WORDS,
          )}
        >
          <Breakable text={code} />
        </code>
        <Press kind="ghost" icon="copy" onClick={copied}>
          {word}
        </Press>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {said?.kind === "copied" ? (
          <span role="status" className="break-words text-meta text-muted">
            {COPIED}
          </span>
        ) : null}
        {said?.kind === "refused" ? (
          <span role="alert" className="break-words text-meta text-red">
            {REFUSED}
          </span>
        ) : null}
      </div>
    </div>
  );
}
