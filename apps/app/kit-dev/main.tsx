import "../src/design-system.css";
import { NO_NAMING } from "../src/comments/naming";

import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { realClient } from "../../../packages/client/src/real";
import { KitPage } from "../src/kit-page/kit-page";
import { browserClock } from "../src/browser-clock";
import { browserScroll, browserVisibility } from "../src/browser-window";
import { useDrafting } from "../src/comments/book";
import { NOWHERE } from "../src/shell/tabs";
import { startNotes, storageKeeps } from "../src/descriptions/starts";
import { windowOf, WindowGiven } from "../src/descriptions/window";
import { WINDOW_REACH } from "../src/kit/offered";
import { platformOf } from "../src/shell/keys";
import { usePageBook } from "../src/pages/context";
import { WHOLE_PAGES } from "../src/pages/book";
import { fakeStored } from "../src/stored/fake";
import { stopsOf } from "../src/conversation/stop";
import { showsOf } from "../src/descriptions/shows";
import { UNLIT, windowScreenOf } from "../src/screen/window-screen";
import { screensOf } from "../src/screen/screen";

const timers = browserClock;

const call = realClient(window.location.origin).call;

const NOTHING_HANDED_IN = "Nothing outside the page is handed in here.";

const starts = startNotes(storageKeeps(window.localStorage));

const stops = stopsOf();
const shows = showsOf();

function KitWindow({ children }: { readonly children: ReactNode }) {
  const drafting = useDrafting(
    call,
    { mint: () => crypto.randomUUID() },
    null,
    NOWHERE,
  );
  const pages = usePageBook(call, WHOLE_PAGES, []);
  return (
    <WindowGiven
      window={windowOf({
        platform: platformOf(navigator.userAgent),
        granted: WINDOW_REACH,
        timers,
        outside: {
          open: () => {},
          copy: () => Promise.reject(new Error(NOTHING_HANDED_IN)),
          file: async () => ({ kind: "refused", why: NOTHING_HANDED_IN }),
        },
        notice: () => {},
        comments: {
          drafting,
          threads: [],
          waiting: [],
          whoOf: (hand) => hand.kind,
          naming: NO_NAMING,
          now: timers.now(),
        },
        viewer: {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          locale: navigator.language,
        },
        aims: { kind: "none" },
        downloads: null,
        scroll: browserScroll,
        visibility: browserVisibility,
        pages,
        startNotes: starts,
        stashes: (key) => ({
          read: () => window.localStorage.getItem(key),
          write: (text) => window.localStorage.setItem(key, text),
        }),
        stored: fakeStored(),
        face: window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light",
        stops,
        shows,
      })}
    >
      {children}
    </WindowGiven>
  );
}

const appearance = new URLSearchParams(location.search).get("appearance");
if (appearance === "dark" || appearance === "light")
  document.documentElement.dataset.appearance = appearance;

screensOf(windowScreenOf(window, UNLIT), document.documentElement);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <KitWindow>
      <div data-app="" className="flex h-dvh flex-col bg-paper text-ink">
        <KitPage />
      </div>
    </KitWindow>
  </StrictMode>,
);
