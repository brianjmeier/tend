import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { browserClock } from "../src/browser-clock";
import { oncePainted } from "../src/browser-window";
import { entrancesAt } from "../src/descriptions/arriving";
import { openingOn, WAITS_HERE } from "../src/start/opening";
import {
  OpeningOver,
  StandsHere,
  WindowShows,
  WindowWaits,
} from "../src/start/opening-view";

const NOWHERE = { read: () => null, write: () => {} };

const opening = openingOn({
  clock: browserClock,
  still: () => false,
  entrances: entrancesAt(NOWHERE, async (claim) => claim()),
  stood: NOWHERE,
  drawn: async () => {},
  painted: oncePainted,
});

const heard: string[] = [];

function Page() {
  const [there, setThere] = useState(false);
  useEffect(() => {
    const timer = browserClock.setTimeout(() => setThere(true), 60);
    return () => browserClock.clearTimeout(timer);
  }, []);
  if (!there) return <WindowWaits waits={WAITS_HERE}>{null}</WindowWaits>;
  const hears = (event: { readonly type: string }) => heard.push(event.type);
  return (
    <>
      <WindowShows kind="garden" />
      <button
        type="button"
        style={{ position: "fixed", inset: 0 }}
        onPointerDown={hears}
        onPointerUp={hears}
        onMouseDown={hears}
        onClick={hears}
      >
        <StandsHere palette="home" here={true} hidden={false}>
          <span style={{ width: 52, height: 56 }} />
        </StandsHere>
      </button>
    </>
  );
}

Object.assign(window, {
  heard,
  lands: () => {
    const now = opening.now();
    return now.kind === "opening" && now.cover.kind === "lifts";
  },
  drawn: () => document.querySelector("[data-rider]") !== null,
  layer: () => document.querySelector("[data-opening]") !== null,
});

createRoot(document.getElementById("root")!).render(
  <OpeningOver opening={opening}>
    <Page />
  </OpeningOver>,
);
