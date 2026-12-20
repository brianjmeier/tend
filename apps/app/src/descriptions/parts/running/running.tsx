import { Running } from "../../../../../../packages/kit/src/parts/running/running";
import { gardenFactsOf } from "../../../../../../packages/view/src/fill";
import type { LineTone } from "../../../../../../packages/view/src/index";
import { Reading, subjectOf, tendyIn, type Live } from "../../live";
import { drawn, Named } from "../drawing";

const NOT_HERE = { words: "The garden in view is not here." };

const NONE_HERE = "No Tendy grows in this garden.";

const TONE: Readonly<Record<LineTone, string>> = {
  plain: "text-muted",
  ok: "text-green",
  warn: "text-amber",
  waits: "text-waits-text",
};

const runningIn = (live: Live) => {
  const tendy = tendyIn(live.data, live.here);
  return tendy === null
    ? null
    : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).running;
};

export const DrawnRunning = drawn(Running, ({ props }) => (
  <Reading find={runningIn} missing={NOT_HERE}>
    {(running) => (
      <Named
        name={props.name}
        level="h3"
        className="flex min-w-0 flex-col gap-1.5"
      >
        {running.items.length === 0 ? (
          <p className="m-0 text-ui text-muted">{NONE_HERE}</p>
        ) : (
          <ul className="m-0 flex list-none flex-wrap gap-x-8 gap-y-1 p-0">
            {running.items.map((item) => (
              <li
                key={item.name}
                className="flex min-w-0 items-baseline gap-2 text-ui"
              >
                <b className="font-medium text-ink">{item.name}</b>
                <span className={TONE[item.tone]}>{item.line}</span>
              </li>
            ))}
          </ul>
        )}
      </Named>
    )}
  </Reading>
));
