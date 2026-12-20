import { useContext } from "react";

import { OpenTour, TakeTour } from "../first-home";
import { Fold } from "../kit/fold";
import { facedKey, facedWords } from "../shell/key-face";
import { Kbd } from "../kit/primitives";
import { OverlaySettings } from "../overlay/overlay-settings";
import type { OverlaySwitch } from "../overlay/switch";
import { KEY_GROUPS, KEY_ROWS } from "../shell/keys";
import { CardDivider } from "./group";
import { LABEL, ROW } from "./row";

function KeyGroup({ group }: { readonly group: (typeof KEY_GROUPS)[number] }) {
  return (
    <div data-key-group={group} className="last:[&>div:last-child]:border-b-0">
      <CardDivider name={group} />
      {KEY_ROWS.filter((shortcut) => shortcut.group === group).map(
        (shortcut) => (
          <div
            key={shortcut.keys.printed}
            className={ROW}
            data-key-row={shortcut.keys.printed}
          >
            <span className={LABEL}>
              {facedWords(shortcut.words, shortcut.words)}
            </span>
            <span className="inline-flex flex-none gap-1">
              {shortcut.keys.printed.split(" · ").map((part) => (
                <Kbd key={part}>{facedKey(part)}</Kbd>
              ))}
            </span>
          </div>
        ),
      )}
    </div>
  );
}

export function KeyboardSection({
  overlay,
}: {
  readonly overlay: OverlaySwitch | null;
}) {
  const tour = useContext(OpenTour);
  return (
    <>
      {overlay === null ? null : <OverlaySettings overlay={overlay} />}
      {tour && (
        <div className={ROW}>
          <span className={LABEL}>Practice garden</span>
          <TakeTour begin={tour} />
        </div>
      )}
      <Fold
        summary={
          <>
            <span className="min-w-0 flex-1">Keyboard shortcuts</span>
            <span className="flex-none text-meta font-normal text-muted">
              {KEY_ROWS.length}
            </span>
          </>
        }
        voice="row"
        className="border-b border-line"
        marks={{ "data-key-shortcuts": "" }}
        opens={false}
      >
        {KEY_GROUPS.map((group) => (
          <KeyGroup key={group} group={group} />
        ))}
      </Fold>
    </>
  );
}
