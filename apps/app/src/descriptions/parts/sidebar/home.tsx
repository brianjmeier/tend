import { useState } from "react";

import {
  gardenTreeOf,
  homePoseOf,
  tendiesWords,
} from "../../../../../../packages/view/src/fill";
import type { MoveAsked } from "../../../../../../packages/view/src/index";
import { Sprite } from "../../../face/sprite";
import { cx } from "../../../kit/icons";
import { usePhoneApp } from "../../../kit/offered";
import { navGround, navRowClass } from "../../../kit/primitives";
import { useGardenChosen } from "../../garden-chosen";
import { useHomeDrop } from "../../home-drop";
import { useLive, waitersIn } from "../../live";
import { AskedMove, RefusingMove } from "../gardens/asked-move";

const HOME_OPENED = { kind: "open", subject: { kind: "home" } } as const;

const UNDER_THE_NAME = 42;

const waitingWords = (waiting: number): string =>
  `${tendiesWords(waiting)} ${waiting === 1 ? "waits" : "wait"} on you`;

export function HomePress({ word }: { readonly word: string }) {
  const live = useLive();
  const mobile = usePhoneApp();
  const drop = useHomeDrop();
  const chosen = useGardenChosen(live);
  const [refusing, setRefusing] = useState<MoveAsked | null>(null);
  const home = gardenTreeOf(live.data, live.now)?.home ?? null;
  const waiting = waitersIn(live).length;
  const here = home !== null && chosen === home.id;
  return (
    <>
      <button
        type="button"
        ref={(element) => {
          if (drop === null) return;
          drop.seat.current =
            element === null || home === null
              ? null
              : { garden: home.id, element };
        }}
        data-home-press=""
        aria-current={here ? "page" : undefined}
        aria-description={waiting === 0 ? undefined : waitingWords(waiting)}
        className={cx(
          navRowClass("window"),
          "pr-2 pl-3 font-semibold",
          mobile ? "min-h-14 gap-3 rounded-press py-1.5" : "min-h-10",
          drop?.aimed
            ? "bg-accent-wash ring-1 ring-inset ring-accent"
            : navGround("window", here),
        )}
        onClick={() => void live.act(HOME_OPENED)}
      >
        <Sprite
          palette="home"
          size="small"
          pose={homePoseOf(live.data)}
          ahead={null}
        />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{word}</span>
        {waiting === 0 ? null : (
          <span
            data-home-waits=""
            aria-hidden="true"
            className="min-w-5 flex-none rounded-full bg-waits-wash px-1.5 text-center text-fact leading-5 font-semibold text-waits-text tabular-nums"
          >
            {waiting}
          </span>
        )}
      </button>
      {home === null
        ? null
        : home.moves.asked.map((asked) => (
            <AskedMove
              key={asked.tendy}
              head={home.id}
              indent={UNDER_THE_NAME}
              asked={asked}
              act={live.act}
              onRefuse={() => setRefusing(asked)}
            />
          ))}
      {home === null || refusing === null ? null : (
        <RefusingMove
          head={home.id}
          asked={refusing}
          act={live.act}
          onClose={() => setRefusing(null)}
        />
      )}
    </>
  );
}
