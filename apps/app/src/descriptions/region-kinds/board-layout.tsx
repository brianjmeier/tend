import { useCallback, useEffect, useState } from "react";
import {
  SETTINGS_TOPICS,
  type BoardLayout,
} from "../../../../../packages/protocol/src/index";
import type { TendyRowHead } from "../../../../../packages/view/src/index";
import { ModalLayer, ModalPanel } from "../../kit/modal-layer";
import { useMachineWords } from "../../kit/offered";
import { Press } from "../../kit/primitives";
import { useCover } from "../../kit/use-overlay-focus";
import { tendyIn, useLive } from "../live";
import { usePresses } from "../presses";

const SWITCH = {
  saved: { kind: "primary", icon: "grid", label: "Use toolkit layout" },
  following: { kind: "quiet", icon: "undo", label: "Restore saved layout" },
} as const;

export function BoardLayoutDialog({
  row,
  close,
}: {
  readonly row: TendyRowHead;
  readonly close: () => void;
}) {
  const { ask } = usePresses();
  const cover = useCover("button", close);
  const [layout, setLayout] = useState<BoardLayout | null>(null);
  const [busy, setBusy] = useState(false);
  const tendy = row.id;
  const check = useCallback(
    async (choice: string | null) => {
      setBusy(true);
      setLayout(await ask({ kind: "boardLayout", tendy, choice }));
      setBusy(false);
    },
    [ask, tendy],
  );
  useEffect(() => {
    void check(null);
  }, [check]);
  const { data } = useLive();
  const machine = tendyIn(data, tendy)?.machine;
  const words = useMachineWords();
  const host =
    machine === undefined
      ? "the machine running this garden"
      : words(data)(machine);
  return (
    <ModalLayer
      over="window"
      dismiss={close}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] dims-in grid place-items-center bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label="Board layout"
        className="covers-in flex w-[420px] max-w-[calc(100vw-32px)] flex-col gap-3 rounded-palette p-4 text-ui floating"
      >
        <h2 className="m-0 text-pane-title font-semibold">Board layout</h2>
        <div
          role="status"
          aria-busy={busy}
          className="flex flex-col gap-2 text-muted"
        >
          {layout === null ? (
            "Checking the toolkit…"
          ) : layout.kind === "refused" ? (
            layout.why
          ) : (
            <>
              <div className="text-ink [overflow-wrap:anywhere]">
                {row.name} ·{" "}
                <span className="font-mono text-meta">{layout.component}</span>
              </div>
              {layout.kind === "saved" ? (
                <>
                  This garden has a saved layout. Switch to the toolkit layout
                  installed on {host} to follow future updates. Your notes and
                  settings stay in place. You can restore the saved layout until
                  the next board edit.
                </>
              ) : (
                <>
                  This garden follows the toolkit layout on {host}. New layouts
                  appear automatically when the toolkit updates. For built-in
                  toolkits, check Settings → {SETTINGS_TOPICS.updates}.
                </>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Press kind="quiet" icon="x" onClick={close}>
            Close
          </Press>
          {busy ? null : layout?.kind === "saved" ||
            layout?.kind === "following" ? (
            <Press
              kind={SWITCH[layout.kind].kind}
              icon={SWITCH[layout.kind].icon}
              onClick={() => void check(layout.choice)}
            >
              {SWITCH[layout.kind].label}
            </Press>
          ) : layout?.kind === "refused" ? (
            <Press kind="quiet" icon="retry" onClick={() => void check(null)}>
              Check again
            </Press>
          ) : null}
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}
