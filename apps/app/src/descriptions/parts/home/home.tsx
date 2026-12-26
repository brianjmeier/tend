import { useState } from "react";

import { Home } from "../../../../../../packages/kit/src/parts/home/home";
import { faceIn } from "../../../../../../packages/view/src/calls";
import {
  gardenTreeOf,
  waitsOnYouWords,
} from "../../../../../../packages/view/src/fill";
import {
  homeOf,
  type MoveAsked,
} from "../../../../../../packages/view/src/index";
import { Sprite } from "../../../face/sprite";
import { cx } from "../../../kit/icons";
import { useTouched } from "../../../screen/on-screen";
import {
  DROP_GROUND,
  navGround,
  navRowClass,
  sideLineRoom,
} from "../../../kit/primitives";
import { useGardenChosen } from "../../garden-chosen";
import { useHomeDrop } from "../../home-drop";
import { useLive, waitersIn } from "../../live";
import { COUNT_VOICE } from "../../region-kinds/count-voice";
import { drawn } from "../drawing";
import { AskedMove, RefusingMove } from "../gardens/asked-move";

const HOME_OPENED = { kind: "open", subject: { kind: "home" } } as const;

const UNDER_THE_NAME = 42;

function HomePress({ word }: { readonly word: string }) {
  const live = useLive();
  const mobile = useTouched();
  const drop = useHomeDrop();
  const chosen = useGardenChosen(live);
  const [refusing, setRefusing] = useState<MoveAsked | null>(null);
  const home = gardenTreeOf(live.data, live.now)?.home ?? null;
  const waiting = waitersIn(live).length;
  const here = home !== null && chosen === home.id;
  const tendy = homeOf(live.data);
  return (
    <>
      <button
        type="button"
        ref={drop?.seat}
        data-home-press=""
        aria-current={here ? "page" : undefined}
        aria-description={waitsOnYouWords(waiting) ?? undefined}
        className={cx(
          navRowClass("window"),
          "pr-2 pl-3 font-semibold",
          sideLineRoom(mobile),
          drop?.aimed ? DROP_GROUND : navGround("window", here),
        )}
        onClick={() => void live.act(HOME_OPENED)}
      >
        <Sprite
          palette="home"
          size="small"
          pose={tendy === null ? "quiet" : faceIn(live.data, tendy).pose}
          ahead={null}
        />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{word}</span>
        {waiting === 0 ? null : (
          <span
            data-home-waits=""
            aria-hidden="true"
            className={cx("flex-none", COUNT_VOICE.loud)}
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

export const DrawnHome = drawn(Home, ({ props }) => (
  <HomePress word={props.word} />
));
