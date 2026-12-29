import { useRef, useState, type ReactNode } from "react";

import { Press } from "../../../kit/primitives";
import { ReceivePress } from "../../../kit/press-card";
import { openGarden } from "../../../transcript/tendy-refs";
import type { BoardResult, Send } from "../../acts";
import { WindowCover } from "../overlay/covering";

export function GardenPresses({
  act,
  children,
}: {
  readonly act: Send;
  readonly children: ReactNode;
}) {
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
      {children}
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
