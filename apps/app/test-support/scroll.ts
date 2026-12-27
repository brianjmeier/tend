import type { Size } from "../src/kit/measure";
import {
  entryHolding,
  type Box,
  type NearView,
  type RevealWay,
  type Scroll,
  type ScrollAnchor,
  type Spot,
} from "../src/transcript/scroll";

export type FakeScroll = Scroll & {
  near: Scroll["near"];
  readonly held: ScrollAnchor[];
  readonly heldOn: HTMLElement[];
  readonly bottoms: { count: number };
  readonly bottomed: HTMLElement[];
  readonly moved: number[];
  readonly revealed: {
    readonly element: HTMLElement;
    readonly way: RevealWay;
  }[];
  readonly revealedAcross: {
    readonly element: HTMLElement;
    readonly row: HTMLElement;
  }[];
  readonly resize: () => void;
  readonly resizeWhere: (changed: (element: HTMLElement) => boolean) => void;
  readonly watched: () => number;
  readonly watchedOn: () => readonly HTMLElement[];
  at: ScrollAnchor | null;
  close: boolean;
  top: number;
  foot: number;
  shown: readonly number[];
  wide: number;
  tall: number;
  room: number | null;
  sizeOf: (element: HTMLElement) => Size | null;
  placeOf: (element: HTMLElement) => Size | null;
  extent: Size;
  boxOf: (element: HTMLElement) => Box;
  aboveOf: (element: HTMLElement) => number | null;
  pointedAt: (document: Document, at: Spot) => Element | null;
  isNearView: (element: Element) => boolean;
  readonly moveView: () => void;
};

export const fakeScroll = (): FakeScroll => {
  const watchers = new Set<{
    readonly changed: () => void;
    readonly on: HTMLElement | null;
  }>();
  const views = new Set<() => void>();
  const groups = new Set<{
    readonly changed: () => void;
    readonly on: Set<HTMLElement>;
  }>();
  const fake: FakeScroll = {
    held: [],
    heldOn: [],
    bottoms: { count: 0 },
    bottomed: [],
    moved: [],
    revealed: [],
    revealedAcross: [],
    at: null,
    close: true,
    top: 0,
    foot: 0,
    shown: [],
    wide: 640,
    tall: 0,
    room: null,
    sizeOf: () => null,
    placeOf: () => null,
    extent: { width: 0, height: 0 },
    size: (element) =>
      fake.sizeOf(element) ?? { width: fake.wide, height: fake.tall },
    place: (element) => fake.placeOf(element) ?? fake.extent,
    boxOf: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    aboveOf: () => null,
    roomAbove: (element) => fake.aboveOf(element),
    pointedAt: () => null,
    isNearView: (element) => !element.hasAttribute("data-earlier"),
    pointed: (document, at) => fake.pointedAt(document, at),
    box: (element) => fake.boxOf(element),
    inFlow: (element) => fake.boxOf(element),
    viewport: () => ({ anchor: fake.at, seen: fake.shown }),
    hold: (log, anchor) => {
      const entry = entryHolding(log, anchor.row);
      if (entry === null) return false;
      fake.held.push(anchor);
      fake.heldOn.push(entry);
      return true;
    },
    near: (_log, within) => fake.close && fake.top >= fake.foot - within,
    position: (log) => (log.isConnected ? fake.top : 0),
    end: () => fake.foot,
    bottom: (log) => {
      fake.bottoms.count += 1;
      fake.bottomed.push(log);
    },
    move: (_log, position) => void fake.moved.push(position),
    reveal: (element, way) => void fake.revealed.push({ element, way }),
    revealAcross: (element, row) =>
      void fake.revealedAcross.push({ element, row }),
    resized: (log, changed) => {
      const watcher = { changed, on: log };
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    sizes: (changed) => {
      const group = { changed, on: new Set<HTMLElement>() };
      groups.add(group);
      return {
        watch: (element) => void group.on.add(element),
        unwatch: (element) => void group.on.delete(element),
        stop: () => void groups.delete(group),
      };
    },
    under: (_element, changed) => {
      const watcher = { changed: () => changed(fake.room), on: null };
      watcher.changed();
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    nearView: (_root, elements, _marginPx, changed) => {
      const tell = (): void =>
        changed(
          elements.map((element): NearView => ({
            element,
            shown: fake.isNearView(element),
          })),
        );
      tell();
      views.add(tell);
      return () => void views.delete(tell);
    },
    moveView: () => views.forEach((tell) => tell()),
    resize: () => {
      watchers.forEach((watcher) => watcher.changed());
      groups.forEach((group) => group.changed());
    },
    resizeWhere: (changed) => {
      [...watchers]
        .filter((watcher) => watcher.on !== null && changed(watcher.on))
        .forEach((watcher) => watcher.changed());
      [...groups]
        .filter((group) => [...group.on].some(changed))
        .forEach((group) => group.changed());
    },
    watched: () => watchers.size + groups.size,
    watchedOn: () =>
      [...watchers].flatMap((watcher) =>
        watcher.on === null ? [] : [watcher.on],
      ),
  };
  return fake;
};

export const stripsUnlaid = (element: HTMLElement): Size | null =>
  element.closest("[data-pane-strip]") === null
    ? null
    : { width: 0, height: 0 };

// The observer can attach after the page appears. Only the first marker
// reached by this scroll is visible. A prepended page moves the next one away.
export const reachEarlier = (scroll: FakeScroll): void => {
  const was = scroll.isNearView;
  scroll.isNearView = (element) => {
    if (!element.hasAttribute("data-earlier")) return was(element);
    scroll.isNearView = was;
    return true;
  };
  scroll.moveView();
};

// WebKit can lower the position while it lays out new words, though the end stays put.
export const loweringScroll = (by: number): FakeScroll => {
  const scroll = fakeScroll();
  let laid: string | null = null;
  const layOut = (log: HTMLElement): void => {
    if (laid !== null && laid !== log.textContent) scroll.top -= by;
    laid = log.textContent;
  };
  const { position, near, bottom, move } = scroll;
  return Object.assign(scroll, {
    position: (log: HTMLElement) => {
      layOut(log);
      return position(log);
    },
    near: (log: HTMLElement, within: number) => {
      layOut(log);
      return near(log, within);
    },
    bottom: (log: HTMLElement) => {
      layOut(log);
      bottom(log);
      scroll.top = scroll.foot;
    },
    move: (log: HTMLElement, to: number) => {
      layOut(log);
      move(log, to);
      scroll.top = Math.min(to, scroll.foot);
    },
  });
};
