import { useLayoutEffect, useRef, type ReactNode } from "react";

import type { Acts, AskView } from "../../../../packages/view/src/index";
import { revisionOf } from "../asks/selections";
import { CallCard } from "../asks/call-card";
import { SaidSettings } from "../asks/said-settings";
import { Skipping } from "../asks/skip";
import { isEditable, shortcutOf, type Platform } from "../shell/keys";
import { useWords, WordsContext } from "../transcript/words-context";
import { moreWords, type WaitingCard as Waiting } from "./cards";
import { useStoodAWhile, type StandTimers } from "./stood";

function KeyboardGoesOn({
  to,
  children,
}: {
  readonly to: () => void;
  readonly children: ReactNode;
}) {
  const inside = useRef(false);
  const next = useRef(to);
  next.current = to;
  useLayoutEffect(
    () => () => {
      if (inside.current) next.current();
    },
    [],
  );
  return (
    <div
      onFocus={() => {
        inside.current = true;
      }}
      onBlur={({ currentTarget, relatedTarget, target }) => {
        inside.current =
          currentTarget.contains(relatedTarget ?? document.activeElement) ||
          target.matches(":disabled");
      }}
    >
      {children}
    </div>
  );
}

export const JUST_CHANGED = "The card changed just now.";

export function WaitingCard({
  waiting: { card, more },
  platform,
  clock,
  onAct,
  onSkip,
  onGone,
}: {
  readonly waiting: Waiting;
  readonly platform: Platform;
  readonly clock: StandTimers;
  readonly onAct: Acts;
  readonly onSkip: (card: AskView) => void;
  readonly onGone: () => void;
}) {
  const others = moreWords(more);
  const stood = useStoodAWhile(card.key, clock);
  const stoodAsItIs = useStoodAWhile(`${card.key} ${revisionOf(card)}`, clock);
  const answers: Acts = (act) =>
    stoodAsItIs ? onAct(act) : Promise.reject(new Error(JUST_CHANGED));
  const words = useWords();
  const opens = (href: string): void =>
    stoodAsItIs
      ? words.open(href)
      : words.notice({ words: JUST_CHANGED, tone: "info" });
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
        <KeyboardGoesOn key={card.key} to={onGone}>
          <WordsContext.Provider value={{ ...words, open: opens }}>
            <CallCard
              call={card}
              onAct={answers}
              opens={false}
              rows={SaidSettings}
            />
          </WordsContext.Provider>
          {others === null ? null : (
            <p className="m-0 text-meta text-muted">{others}</p>
          )}
        </KeyboardGoesOn>
      </Skipping.Provider>
    </div>
  );
}
