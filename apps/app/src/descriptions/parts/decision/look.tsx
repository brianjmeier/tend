import { useState } from "react";

import {
  askerWords,
  seenAllOf,
  type Group,
  type LookView,
} from "../../../../../../packages/view/src/asks";
import { CallFoot, OpenPress } from "../../../asks/call-parts";
import { clearTogether } from "../../../asks/clear-all";
import { LookBody, useLooking } from "../../../asks/look";
import { FOCUS_RING } from "../../../kit/primitives";
import {
  InOneCard,
  useCardKeys,
  useCardSelected,
  useOneCardTitle,
} from "../../card";
import type { Live } from "../../live";
import { CardFace } from "../card/card";
import { PressButton } from "../../../kit/press-button";
import { CallHeader, CallSection } from "./call-section";
import { linksByName } from "../../../../../../packages/protocol/src/index";

const WAITS = "For you to look at";

const SHARED_RING =
  "rounded-press focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-6";

export function DrawnLook({
  look,
  live,
}: {
  readonly look: LookView;
  readonly live: Live;
}) {
  const shared = useOneCardTitle() !== null;
  const selected = useCardSelected();
  const looking = useLooking(look, live.act);
  const own = look.who.id === live.here;
  const when = `shown ${look.at} ago`;
  return (
    <CardFace stop={false}>
      <CallSection
        view={look}
        name={`${askerWords(look.who.name, "look")}: ${linksByName(look.title)}`}
        header={
          shared ? (
            <p className="m-0 text-meta text-muted">{when}</p>
          ) : (
            <CallHeader view={look} own={own} waits={WAITS} when={when} />
          )
        }
        why={looking.why}
        stop
        ring={shared ? SHARED_RING : selected ? "outline-none" : FOCUS_RING}
        keys={useCardKeys(looking.keys)}
      >
        <LookBody
          look={look}
          looking={looking}
          opens={!shared && !own}
          onAct={live.act}
        />
      </CallSection>
    </CardFace>
  );
}

export function DrawnLooks({
  looks,
  live,
}: {
  readonly looks: Group<LookView>;
  readonly live: Live;
}) {
  const [going, setGoing] = useState(false);
  const [first] = looks;
  const own = first.who.id === live.here;
  const all = seenAllOf(looks);
  const seeAll = () => {
    setGoing(true);
    void clearTogether(all.acts, live.act).then(() => setGoing(false));
  };
  return (
    <CardFace stop={false}>
      <CallHeader view={first} own={own} waits={WAITS} when={null} />
      <InOneCard.Provider value={first.title}>
        <div className="flex w-full min-w-0 flex-col divide-y divide-line">
          {looks.map((look) => (
            <div key={look.key} className="min-w-0 py-4 first:pt-2.5">
              <DrawnLook look={look} live={live} />
            </div>
          ))}
        </div>
      </InOneCard.Provider>
      <div className="w-full">
        <CallFoot ref={null} lined>
          <PressButton
            look="ghost"
            glyph={going ? "busy" : "close_all"}
            word={all.word}
            title={all.says}
            aria-busy={going || undefined}
            disabled={going || all.acts.length === 0}
            onPress={seeAll}
          />
          {own ? null : <OpenPress view={first} onAct={live.act} />}
        </CallFoot>
      </div>
    </CardFace>
  );
}
