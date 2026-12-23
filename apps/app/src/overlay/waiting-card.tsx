import type { Acts, AskView } from "../../../../packages/view/src/index";
import { CallCard } from "../asks/call-card";
import { SaidSettings } from "../asks/said-settings";
import { Skipping } from "../asks/skip";
import { isEditable, shortcutOf, type Platform } from "../shell/keys";
import { moreWords, type WaitingCard as Waiting } from "./cards";
import { useStoodAWhile, type StandTimers } from "./stood";

const JUST_CHANGED = "The card changed just now.";

/** One card that waits, as Tend draws it, above Home's chat. */
export function WaitingCard({
  waiting: { card, more },
  platform,
  clock,
  onAct,
  onSkip,
}: {
  readonly waiting: Waiting;
  readonly platform: Platform;
  readonly clock: StandTimers;
  readonly onAct: Acts;
  readonly onSkip: (card: AskView) => void;
}) {
  const others = moreWords(more);
  const stood = useStoodAWhile(card.key, clock);
  const stoodAsItIs = useStoodAWhile(`${card.key} ${card.version}`, clock);
  const answers: Acts = (act) =>
    stoodAsItIs ? onAct(act) : Promise.reject(new Error(JUST_CHANGED));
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
          onAct={answers}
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
