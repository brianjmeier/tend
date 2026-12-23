import { useEffect, useState } from "react";

import type { Clock } from "../../../../packages/world/src/index";
import type { Acts, AskView } from "../../../../packages/view/src/index";
import { CallCard } from "../asks/call-card";
import { SaidSettings } from "../asks/said-settings";
import { Skipping } from "../asks/skip";
import { isEditable, shortcutOf, type Platform } from "../shell/keys";
import { moreWords, type WaitingCard as Waiting } from "./cards";

/** The second press of a double one never lands on a card that has just come under it. */
export const PRESSED_AFTER_MS = 500;

const useStoodAWhile = (
  card: string,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
): boolean => {
  const [stood, setStood] = useState<string | null>(null);
  useEffect(() => {
    const timer = clock.setTimeout(() => setStood(card), PRESSED_AFTER_MS);
    return () => clock.clearTimeout(timer);
  }, [card, clock]);
  return stood === card;
};

/** A card another Tendy raised, as Tend draws it, over Home's chat. */
export function WaitingCard({
  waiting: { card, more },
  platform,
  clock,
  onAct,
  onSkip,
}: {
  readonly waiting: Waiting;
  readonly platform: Platform;
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly onAct: Acts;
  readonly onSkip: (card: AskView) => void;
}) {
  const others = moreWords(more);
  const stood = useStoodAWhile(card.key, clock);
  return (
    <div
      data-overlay-card={card.ask}
      inert={!stood}
      className="max-h-[55%] flex-none overflow-y-auto border-0 border-b border-solid border-line pb-2"
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          isEditable(event.target) ||
          shortcutOf(platform, event)?.command("s").kind !== "skip"
        )
          return;
        event.preventDefault();
        onSkip(card);
      }}
    >
      <Skipping.Provider value={() => onSkip(card)}>
        <CallCard
          key={card.key}
          call={card}
          onAct={onAct}
          opens={false}
          rows={SaidSettings}
        />
      </Skipping.Provider>
      {others === null ? null : (
        <p className="m-0 text-meta text-muted">{others}</p>
      )}
    </div>
  );
}
