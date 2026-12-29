import { useMemo, useRef, useState, type ReactNode } from "react";

import { Press } from "../../../kit/primitives";
import type { ListItem } from "../../../../../../packages/view/src/index";
import { PressNames, ReceivePress } from "../../../kit/press-card";
import { openGarden } from "../../../transcript/tendy-refs";
import type { BoardResult, Send } from "../../acts";
import { WindowCover } from "../overlay/covering";

const namesOf = (items: readonly ListItem[]) => {
  const names = new Map<number, string>();
  const counts = new Map<string, number>();
  const rows = items.flatMap((item) =>
    [item.press, item.also].flatMap((press) => {
      if (press === null) return [];
      const label = press.label;
      const title = `${label}: ${item.title}`;
      const detail = item.end || item.reference;
      const full = detail ? `${title} · ${detail}` : title;
      for (const word of new Set([label, title, full]))
        counts.set(word, (counts.get(word) ?? 0) + 1);
      return [{ at: press.at, label, title, full }];
    }),
  );
  for (const { at, label, title, full } of rows) {
    if (counts.get(label) === 1) continue;
    names.set(
      at,
      counts.get(title) === 1
        ? title
        : counts.get(full) === 1
          ? full
          : `${full} (${at + 1})`,
    );
  }
  return names;
};

export function GardenPresses({
  act,
  items,
  children,
}: {
  readonly act: Send;
  readonly items: readonly ListItem[];
  readonly children: ReactNode;
}) {
  const names = useMemo(() => namesOf(items), [items]);
  const latest = useRef(0);
  const [detail, setDetail] = useState<Extract<
    BoardResult,
    { kind: "detail" }
  > | null>(null);
  const receive = () => {
    const turn = ++latest.current;
    return (answer: BoardResult) => {
      if (latest.current !== turn) return;
      if (answer.kind === "started") void openGarden(act, answer.tendy);
      else setDetail(answer);
    };
  };
  const close = () => setDetail(null);
  return (
    <ReceivePress.Provider value={receive}>
      <PressNames.Provider value={names}>{children}</PressNames.Provider>
      {detail === null ? null : (
        <WindowCover
          name={detail.title}
          role="dialog"
          into="button"
          surface="m-auto max-h-[85dvh] w-full max-w-2xl overflow-hidden bg-card p-4"
          onClose={close}
        >
          <div className="flex items-start gap-2 pb-2">
            <h2 className="m-0 min-w-0 flex-1 wrap-anywhere text-pane-title font-semibold text-ink line-clamp-3">
              {detail.title}
            </h2>
            <Press kind="ghost" icon="x" onClick={close}>
              Close
            </Press>
          </div>
          <div
            tabIndex={0}
            className="min-h-0 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-ui text-ink"
          >
            {detail.text}
          </div>
        </WindowCover>
      )}
    </ReceivePress.Provider>
  );
}
