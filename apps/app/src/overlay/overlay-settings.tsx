import { useEffect, useState, useSyncExternalStore } from "react";

import {
  pressedKeys,
  type Keys,
} from "../../../../packages/protocol/src/overlay";
import { Kbd, Press } from "../kit/primitives";
import { Switch } from "../kit/switch";
import { cx } from "../kit/icons";
import { ROW, ROW_LINE, WRAPPED_LABEL } from "../settings/row";
import { RowLabel } from "../settings/row-label";
import { keysPrinted, keysSaid, type OverlaySwitch } from "./switch";

const TITLE = "Home's Tendy over your other windows";

const KEYS_TITLE = "The keys that open and put away Home's Tendy from any app";

const HELD_ELSEWHERE =
  "If nothing happens when you press them, another app may hold them: change them here.";

const useNextKeys = (
  listening: boolean,
  heard: (keys: Keys | null) => void,
): void => {
  useEffect(() => {
    if (!listening) return;
    const down = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape") return heard(null);
      const keys = pressedKeys(event);
      if (keys !== null) heard(keys);
    };
    const cancel = (): void => heard(null);
    window.addEventListener("keydown", down, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("blur", cancel);
    };
  }, [listening, heard]);
};

export function OverlaySettings({
  overlay,
}: {
  readonly overlay: OverlaySwitch;
}) {
  const chosen = useSyncExternalStore(overlay.watch, overlay.chosen);
  const [listening, setListening] = useState(false);
  const refusal = useSyncExternalStore(overlay.watch, overlay.refused);
  const choose = (choice: Parameters<OverlaySwitch["choose"]>[0]): void =>
    void overlay.choose(choice);
  useNextKeys(listening, (keys) => {
    setListening(false);
    if (keys !== null) choose({ ...chosen, keys });
  });
  return (
    <section
      aria-label={TITLE}
      data-overlay-settings=""
      className="border-b border-line"
    >
      <div className={cx(ROW, "flex-wrap")}>
        <span className={WRAPPED_LABEL}>{TITLE}</span>
        <Switch
          label={TITLE}
          on={chosen.on}
          onFlip={(on) => choose({ ...chosen, on })}
        />
      </div>
      <div className={cx(ROW_LINE, "flex-wrap row-inset")}>
        <RowLabel
          label={KEYS_TITLE}
          sub={
            chosen.on
              ? HELD_ELSEWHERE
              : "Turn on Home's Tendy to use these keys."
          }
        />
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <span
            className="inline-flex gap-1"
            aria-label={keysSaid(chosen.keys)}
          >
            {keysPrinted(chosen.keys).map((part) => (
              <span key={part} data-testid="overlay-key">
                <Kbd>{part}</Kbd>
              </span>
            ))}
          </span>
          {listening ? (
            <>
              <span className="text-ui text-ink" role="status">
                Press the new keys
              </span>
              <Press kind="quiet" icon="x" onClick={() => setListening(false)}>
                Keep these
              </Press>
            </>
          ) : (
            <Press
              kind="quiet"
              icon="keyboard"
              onClick={() => setListening(true)}
            >
              Change the keys
            </Press>
          )}
        </span>
      </div>
      {refusal === null ? null : (
        <p role="alert" className="m-0 pb-2.5 text-meta text-red row-inset">
          {refusal}
        </p>
      )}
    </section>
  );
}
