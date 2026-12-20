import type { Seen, Visibility } from "../src/transcript/visibility";

export type FakeVisibility = Visibility & {
  readonly hide: () => void;
  readonly show: () => void;
  readonly watched: () => number;
  readonly hideBoxes: () => void;
  readonly showBoxes: () => void;
};

type Told = { seen: Seen; readonly watchers: Set<(seen: Seen) => void> };

const toldOf = (): Told => ({ seen: "shown", watchers: new Set() });

const watching = (told: Told, changed: (seen: Seen) => void): (() => void) => {
  told.watchers.add(changed);
  changed(told.seen);
  return () => void told.watchers.delete(changed);
};

const tell = (told: Told, seen: Seen): void => {
  told.seen = seen;
  told.watchers.forEach((changed) => changed(seen));
};

export const fakeVisibility = (): FakeVisibility => {
  const page = toldOf();
  const boxes = toldOf();
  return {
    watch: (changed) => watching(page, changed),
    box: (_element, changed) => watching(boxes, changed),
    hide: () => tell(page, "hidden"),
    show: () => tell(page, "shown"),
    watched: () => page.watchers.size,
    hideBoxes: () => tell(boxes, "hidden"),
    showBoxes: () => tell(boxes, "shown"),
  };
};
