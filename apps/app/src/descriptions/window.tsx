import {
  createContext,
  useContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import {
  CommentsContext,
  type Aim,
  type Commenting,
} from "../comments/context";
import { DownloadsShelf, type DownloadsView } from "../files/downloads";
import { ReachContext, type GardenReach } from "../kit/offered";
import { TimersContext, type Timers } from "../kit/timers";
import { PagesContext } from "../pages/context";
import type { PageBook } from "../pages/book";
import type { Notice } from "../kit/refusal";
import { WordsContext, type Outside, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { ScrollContext, type Scroll } from "../transcript/scroll";
import type { Face } from "../settings/appearance";
import type { Platform } from "../shell/keys";
import { FaceContext } from "../kit/face";
import { VisibilityContext, type Visibility } from "../transcript/visibility";
import { StartNotesContext, type StartNotes } from "./starts";
import type { ViewerClock } from "../transcript/turn-time";
import type { Stashes } from "../composer/stash";
import type { Stored } from "../stored/stored";
import type { Stops } from "../conversation/stop";
import { SelectionIn } from "./selection";
import type { Shows } from "./shows";

export type WindowPorts = {
  readonly platform: Platform;
  readonly granted: GardenReach;
  readonly timers: Timers;
  readonly words: Words;
  readonly comments: Commenting;
  readonly downloads: DownloadsView | null;
  readonly scroll: Scroll;
  readonly visibility: Visibility;
  readonly pages: PageBook;
  readonly startNotes: StartNotes;
  readonly viewer: ViewerClock;
  readonly stashes: Stashes;
  readonly stored: Stored;
  readonly face: Face;
  readonly stops: Stops;
  readonly shows: Shows;
};

export type Aims =
  | {
      readonly kind: "kept";
      readonly aim: Aim | null;
      readonly keep: Dispatch<SetStateAction<Aim | null>>;
    }
  | { readonly kind: "none" };

export type WindowFacts = {
  readonly granted: GardenReach;
  readonly timers: Timers;
  readonly outside: Outside;
  readonly notice: (notice: Notice) => void;
  readonly comments: Omit<Commenting, "aim" | "aimAt" | "spend" | "viewer">;
  readonly aims: Aims;
  readonly downloads: DownloadsView | null;
  readonly scroll: Scroll;
  readonly visibility: Visibility;
  readonly pages: PageBook;
  readonly startNotes: StartNotes;
  readonly viewer: ViewerClock;
  readonly stashes: Stashes;
  readonly stored: Stored;
  readonly face: Face;
  readonly stops: Stops;
  readonly shows: Shows;
  readonly platform: Platform;
};

const aimsOf = (aims: Aims): Pick<Commenting, "aim" | "aimAt" | "spend"> => {
  if (aims.kind === "none")
    return { aim: null, aimAt: () => {}, spend: () => {} };
  return {
    aim: aims.aim,
    aimAt: aims.keep,
    spend: (spent) => aims.keep((held) => (held === spent ? null : held)),
  };
};

export const windowOf = (facts: WindowFacts): WindowPorts => ({
  platform: facts.platform,
  granted: facts.granted,
  timers: facts.timers,
  words: {
    ...facts.outside,
    notice: facts.notice,
    tendies: NO_TENDY_REFS,
    machine: null,
  },
  comments: { ...facts.comments, viewer: facts.viewer, ...aimsOf(facts.aims) },
  downloads: facts.downloads,
  scroll: facts.scroll,
  visibility: facts.visibility,
  pages: facts.pages,
  startNotes: facts.startNotes,
  viewer: facts.viewer,
  stashes: facts.stashes,
  stored: facts.stored,
  face: facts.face,
  stops: facts.stops,
  shows: facts.shows,
});

const Windowed = createContext<WindowPorts | null>(null);

export function WindowGiven({
  window,
  children,
}: {
  readonly window: WindowPorts;
  readonly children: ReactNode;
}) {
  return (
    <Windowed.Provider value={window}>
      <ReachContext.Provider value={window.granted}>
        <TimersContext.Provider value={window.timers}>
          <WordsContext.Provider value={window.words}>
            <CommentsContext.Provider value={window.comments}>
              <DownloadsShelf.Provider value={window.downloads}>
                <ScrollContext.Provider value={window.scroll}>
                  <VisibilityContext.Provider value={window.visibility}>
                    <PagesContext.Provider value={window.pages}>
                      <StartNotesContext.Provider value={window.startNotes}>
                        <FaceContext.Provider value={window.face}>
                          <SelectionIn platform={window.platform}>
                            {children}
                          </SelectionIn>
                        </FaceContext.Provider>
                      </StartNotesContext.Provider>
                    </PagesContext.Provider>
                  </VisibilityContext.Provider>
                </ScrollContext.Provider>
              </DownloadsShelf.Provider>
            </CommentsContext.Provider>
          </WordsContext.Provider>
        </TimersContext.Provider>
      </ReachContext.Provider>
    </Windowed.Provider>
  );
}

export const useWindowPorts = (): WindowPorts => {
  const window = useContext(Windowed);
  if (window === null)
    throw new Error(
      "What this window gives a description is handed in where the description is drawn.",
    );
  return window;
};
