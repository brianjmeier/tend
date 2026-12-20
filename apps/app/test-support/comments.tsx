import { useState, type ReactNode } from "react";

import type { Call } from "../../../packages/client/src/index";
import type {
  Hand,
  Thread,
  WaitingCall,
} from "../../../packages/protocol/src/index";
import type { DrawnPage } from "../../../packages/view/src/index";
import { fixture, standInName } from "../../../packages/view/src/fake";
import { namingIn } from "../src/comments/naming";
import { SelectionIn } from "../src/descriptions/selection";
import type { Ids } from "../../../packages/world/src/index";
import { useDrafting } from "../src/comments/book";
import { CommentsContext, type Aim } from "../src/comments/context";
import { WordsContext } from "../src/transcript/markdown";
import { NO_TENDY_REFS } from "../src/transcript/tendy-refs";
import { PagesGiven } from "./pages";
import { PressesIn } from "../src/descriptions/presses";
import { pressPort, windowFactsOn } from "./descriptions/ports";
import { usePageBook } from "../src/pages/context";
import { WHOLE_PAGES } from "../src/pages/book";
import { windowOf, type WindowPorts } from "../src/descriptions/window";
import { NOWHERE } from "../src/shell/tabs";

export const VIEWER = { timeZone: "UTC", locale: "en-US" } as const;

export type Commented = {
  readonly call: Call;
  readonly ids: Ids;
  readonly threads: readonly Thread[];
  readonly waiting: readonly WaitingCall[];
  readonly named: readonly DrawnPage[];
  readonly now: number;
  readonly children: ReactNode;
};

const whoOf = (hand: Hand): string => {
  if (hand.kind === "person") return "you";
  return hand.kind === "tendy" ? standInName(hand.tendy) : hand.kind;
};

export function CommentsGiven({
  call,
  ids,
  threads,
  waiting,
  named,
  now,
  children,
}: Commented) {
  const drafting = useDrafting(call, ids, { ...fixture(), waiting }, NOWHERE);
  const [aim, setAim] = useState<Aim | null>(null);
  return (
    <WordsContext.Provider
      value={{
        open: () => {},
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
        notice: () => {},
        tendies: NO_TENDY_REFS,
        machine: null,
      }}
    >
      <CommentsContext.Provider
        value={{
          drafting,
          threads,
          waiting,
          whoOf,
          naming: namingIn(fixture()),
          now,
          viewer: VIEWER,
          aim,
          aimAt: setAim,
          spend: (spent) => setAim((held) => (held === spent ? null : held)),
        }}
      >
        <PressesIn presses={pressPort({ sent: () => {}, answers: call })}>
          <PagesGiven call={call} named={named}>
            <SelectionIn platform="mac">{children}</SelectionIn>
          </PagesGiven>
        </PressesIn>
      </CommentsContext.Provider>
    </WordsContext.Provider>
  );
}

export function WindowOf({
  call,
  ids,
  threads,
  waiting,
  named,
  now,
  children,
}: Omit<Commented, "children"> & {
  readonly children: (window: WindowPorts) => ReactNode;
}) {
  const drafting = useDrafting(call, ids, { ...fixture(), waiting }, NOWHERE);
  const [aim, setAim] = useState<Aim | null>(null);
  const pages = usePageBook(call, WHOLE_PAGES, named);
  return children(
    windowOf({
      ...windowFactsOn(call, named),
      pages,
      comments: {
        drafting,
        threads,
        waiting,
        whoOf,
        naming: namingIn(fixture()),
        now,
      },
      viewer: VIEWER,
      aims: { kind: "kept", aim, keep: setAim },
    }),
  );
}

export const readsOf = (draft: Element): string =>
  `${draft.querySelector("[data-draft-place]")?.textContent ?? ""}: ${draft.querySelector("[data-draft-words]")?.textContent ?? ""}`;
