import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useOffered } from "../kit/offered";

import { TendyId, type Subject } from "../../../../packages/protocol/src/index";
import type { Presses, Send as Acts } from "../descriptions/acts";
import type { Layout } from "../screen/screen";
import { cx, Icon, type IconName } from "../kit/icons";
import { MenuButton, type MenuEntry, type MenuItem } from "../kit/menu";
import { EmptyState, Press } from "../kit/primitives";
import { PaneTab } from "../kit/tab";
import { TipGroup } from "../kit/tip";
import { GardenCoverTarget, PaneIdentity } from "./pane-id";
import { ListingKept, useListing, type Listing } from "../descriptions/listing";
import { dropWords, washRectOf, type Washed } from "./drag-target";
import { printedFor, type ShellCommand } from "./keys";
import { PaneMoreContext, type PaneMore } from "./pane-more";
import {
  activated,
  allClosed,
  closable,
  closedIn,
  focusedLeaf,
  focusedOn,
  HOME,
  leafIn,
  leaves,
  movedInto,
  othersClosed,
  paneClosed,
  PANE_MIN_HEIGHT,
  PANE_MIN_WIDTH,
  rightClosed,
  splitWith,
  adjusted,
  evened,
  tabKey,
  type Leaf,
  type PaneId,
  type Panes,
  type Path,
  type Room,
  type Workspace,
} from "./layout";
import { TAB_ICON, type HeldTabs } from "./tabs";
import { shownIn } from "./shown";
import { usePaneDrag, type DragDrop, type PaneDrag } from "./use-pane-drag";
import { GROUND_UNDER_HOME_BAR, SAFE_BOTTOM } from "../screen/ground";
import { useScroll } from "../transcript/scroll";
import { DRAGS } from "../window-room";
import { GlyphPress } from "../kit/glyph-press";

const ARCHIVE: Subject = { kind: "archive" };

const tabAfterKey = (
  leaf: Leaf,
  id: string,
  key: string,
): Subject | undefined => {
  const { tabs } = leaf;
  const index = tabs.findIndex((tab) => tabKey(tab) === id);
  if (index < 0) return;
  if (key === "Home") return tabs[0];
  if (key === "End") return tabs.at(-1);
  if (key === "ArrowRight") return tabs[(index + 1) % tabs.length];
  if (key === "ArrowLeft") return tabs[(index + tabs.length - 1) % tabs.length];
};

export const focusPane = (id: PaneId, tab?: string): void => {
  const pane = document.querySelector<HTMLElement>(`[data-pane="${id}"]`);
  if (!pane) return;
  const destination =
    tab === undefined
      ? pane.querySelector<HTMLElement>('[role="tabpanel"][tabindex]')
      : [
          ...pane.querySelectorAll<HTMLElement>(
            "[data-pane-strip] [data-tab-id]",
          ),
        ].find((item) => item.dataset.tabId === tab);
  (destination ?? pane).focus({ preventScroll: true });
};

export const roomOf = (pane: PaneId): Room => {
  const box = document
    .querySelector(`[data-pane="${pane}"]`)
    ?.getBoundingClientRect();
  return box === undefined
    ? { width: 0, height: 0 }
    : { width: box.width, height: box.height };
};

export const NARROW_WORDS = "This pane is too narrow to split.";

export type ShellProps = {
  readonly layout: Layout;
  readonly held: HeldTabs;
  readonly drawnOf: (tab: Subject, listing: Listing) => ReactNode | null;
  readonly presses: Presses;
  readonly ended: (tendy: TendyId, gone: ReactNode) => ReactNode;
  readonly onWindow: (tab: Subject, from: PaneId) => void;
  readonly onNotice: (words: string) => void;
  readonly stepOf: (leaf: Leaf, delta: -1 | 1) => Subject | null;
  readonly onCommand: (order: ShellCommand) => void;
  readonly steps: StepsPlace;
};

export type StepsPlace = "in each pane" | "in the bar";

type PaneProps = ShellProps & {
  readonly leaf: Leaf;
  readonly many: boolean;
  readonly focused: boolean;
  readonly drag: PaneDrag;
};

type PanelProps = ShellProps & { readonly shownTab: Subject };

type Placement = "screen" | "page" | "garden";

const PLACEMENT: Readonly<Record<Subject["kind"], Placement>> = {
  settings: "screen",
  archive: "screen",
  health: "screen",
  kit: "page",
  terminal: "page",
  home: "garden",
  tendy: "garden",
};

const UNDER_THE_TABS = "pt-5";

const ON_THE_TABS_LINE = "-mb-px h-8 items-center";

const OVER_THE_PAGE = "pointer-events-none absolute inset-x-0 top-0 z-[1]";

const PAGE_PADDING = cx("px-6 pb-5 @max-[560px]/shell:px-4", UNDER_THE_TABS);

export const SHIPPED_FILLS =
  "[&_div:has([data-page-header],[data-settings])]:h-full";

const PLACED = cx(
  "flex min-h-0 flex-1 flex-col bg-paper has-[[data-settings]]:pt-0",
  PAGE_PADDING,
  GROUND_UNDER_HOME_BAR,
);

const GARDEN_BODY = cx(
  UNDER_THE_TABS,
  "px-8 pb-10 @max-[560px]/shell:px-3.5 @max-[560px]/shell:pb-7 has-[[data-conversation]]:!px-0 has-[[data-conversation]]:!pb-0 has-[[data-conversation]]:[&_[data-garden-strip]]:mx-canvas-in has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:mx-canvas-in has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:mt-canvas-in has-[[data-conversation]]:[&_[data-regions-part]:not([data-conversation]_*)]:max-w-reading",
);

function EmptyPanel({ children }: { readonly children: ReactNode }) {
  return (
    <div
      role="tabpanel"
      className={cx(
        "flex min-h-0 flex-1 items-center justify-center",
        PAGE_PADDING,
      )}
    >
      <EmptyState icon="sprout">{children}</EmptyState>
    </div>
  );
}

function Gone({
  label,
  archived,
  onAct,
}: {
  readonly label: string;
  readonly archived: boolean;
  readonly onAct: Acts;
}) {
  if (!archived) return <EmptyPanel>{label} has ended.</EmptyPanel>;
  return (
    <div
      role="tabpanel"
      className={cx(
        "flex min-h-0 flex-1 flex-col items-center justify-center gap-3",
        PAGE_PADDING,
      )}
    >
      <EmptyState icon="sprout">
        {label} is no longer here. It may have been archived.
      </EmptyState>
      <Press
        kind="quiet"
        icon="archive"
        onClick={() => void onAct({ kind: "open", subject: ARCHIVE })}
      >
        Open the Archive
      </Press>
    </div>
  );
}

export function GardenPanel({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setTarget}
      role="tabpanel"
      aria-label={label}
      tabIndex={-1}
      data-described=""
      className="relative flex min-h-0 flex-1 flex-col outline-none"
    >
      <div
        data-board-page=""
        className={cx(
          "flex min-h-0 flex-1 flex-col overflow-y-auto phone:pt-2 phone:[overflow-anchor:none] phone:has-[[data-phone-talk]]:pt-0",
          GARDEN_BODY,
        )}
      >
        <GardenCoverTarget.Provider value={target}>
          {children}
        </GardenCoverTarget.Provider>
      </div>
    </div>
  );
}

function Panel({ shownTab, held, drawnOf, presses, ended }: PanelProps) {
  const listing = useListing();
  const { tabs } = held;
  const offers = useOffered();
  const label = tabs.labelOf(shownTab);
  const placement = PLACEMENT[shownTab.kind];
  const drawn = drawnOf(shownTab, listing);
  if (drawn !== null && placement === "garden")
    return <GardenPanel label={label}>{drawn}</GardenPanel>;
  if (drawn !== null && placement !== "garden")
    return (
      <div
        role="tabpanel"
        aria-label={label}
        className={cx(
          PLACED,
          placement === "screen" && SHIPPED_FILLS,
          "touch:has-[[data-settings]]:px-0! touch:has-[[data-settings]]:pb-0",
        )}
      >
        {drawn}
      </div>
    );
  const gone =
    shownTab.kind === "tendy" && tabs.seen.has(shownTab.tendy) ? (
      <Gone label={label} archived={offers.readArchive} onAct={presses.send} />
    ) : (
      <EmptyPanel>{label} has no board yet.</EmptyPanel>
    );
  return shownTab.kind === "tendy" && offers.readArchive
    ? ended(shownTab.tendy, gone)
    : gone;
}

type StepWords = {
  readonly delta: -1 | 1;
  readonly toward: string;
  readonly none: string;
  readonly icon: IconName;
};

const STEPS: readonly StepWords[] = [
  { delta: -1, toward: "Back to", none: "Nothing to go back to", icon: "left" },
  {
    delta: 1,
    toward: "Forward to",
    none: "Nothing to go forward to",
    icon: "right",
  },
];

const STEP_KEYS: Readonly<Record<-1 | 1, string>> = {
  [-1]: printedFor({ kind: "history", delta: -1 }, "⌘"),
  1: printedFor({ kind: "history", delta: 1 }, "⌘"),
};

export const KEYED_STEPS = (delta: -1 | 1): string | null => STEP_KEYS[delta];

export const UNKEYED_STEPS = (): string | null => null;

type StepsProps = {
  readonly stepTo: (delta: -1 | 1) => Subject | null;
  readonly labelOf: (tab: Subject) => string;
  readonly onStep: (delta: -1 | 1) => void;
  readonly printed: (delta: -1 | 1) => string | null;
};

export function PaneSteps({ stepTo, labelOf, onStep, printed }: StepsProps) {
  return (
    <span
      data-pane-steps=""
      className={cx(
        "pointer-events-auto flex flex-none gap-0.5",
        ON_THE_TABS_LINE,
      )}
    >
      <TipGroup>
        {STEPS.map((words) => {
          const step = stepTo(words.delta);
          const said =
            step === null ? words.none : `${words.toward} ${labelOf(step)}`;
          return (
            <GlyphPress
              mark={null}
              key={words.delta}
              glyph={words.icon}
              words={said}
              keys={printed(words.delta)}
              look="square"
              current={false}
              disabled={step === null}
              onPress={() => onStep(words.delta)}
            />
          );
        })}
      </TipGroup>
    </span>
  );
}

const GROUPS_APART = 12;

const PANE_TOP = "flex min-h-10 flex-none items-end gap-x-3 pl-[14px]";

const OVER_THE_STRIP = "bg-paper shadow-[inset_0_-1px_0_var(--color-line)]";

type FocusedProps = {
  readonly held: HeldTabs;
  readonly stepOf: (leaf: Leaf, delta: -1 | 1) => Subject | null;
  readonly onCommand: (order: ShellCommand) => void;
  readonly printed: (delta: -1 | 1) => string | null;
};

export function FocusedSteps({
  held,
  stepOf,
  onCommand,
  printed,
}: FocusedProps) {
  return (
    <PaneSteps
      stepTo={(delta) => stepOf(focusedLeaf(held.tabs.workspace), delta)}
      labelOf={held.tabs.labelOf}
      onStep={(delta) => onCommand({ kind: "history", delta })}
      printed={printed}
    />
  );
}

const HEAD_ROWS = "[data-garden-strip], [data-page-header]";

const HEAD_NAMES = "h1, [data-page-title]";

const HEAD_BESIDE_STEPS =
  "[&_[data-beside-steps]]:ms-(--steps-room)! [&_[data-beside-steps]]:-mt-(--head-lift)!";

const clippingTop = (
  head: HTMLElement,
  holder: HTMLElement,
  boxOf: (el: HTMLElement, inside: HTMLElement) => { readonly y: number },
): number => {
  let current = head.parentElement;
  while (current !== null && current !== holder) {
    const overflow = getComputedStyle(current).overflowY;
    if (
      overflow === "auto" ||
      overflow === "scroll" ||
      overflow === "hidden" ||
      overflow === "clip"
    ) {
      return boxOf(current, holder).y;
    }
    current = current.parentElement;
  }
  return 0;
};

const useHeadBesideSteps = (
  top: { readonly current: HTMLElement | null },
  floating: boolean,
): void => {
  const scroll = useScroll();
  useLayoutEffect(() => {
    const row = top.current;
    const holder = row?.parentElement ?? null;
    const arrows = row?.querySelector<HTMLElement>("[data-pane-steps]") ?? null;
    if (!floating || row === null || holder === null || arrows === null) return;
    const marked: { head: HTMLElement | null } = { head: null };
    const unmark = (): void => {
      marked.head?.removeAttribute("data-beside-steps");
      marked.head?.removeAttribute("data-tauri-drag-region");
      marked.head?.style.removeProperty("--steps-room");
      marked.head?.style.removeProperty("--head-lift");
      marked.head = null;
    };
    const measure = (): void => {
      const name = holder.querySelector<HTMLElement>(HEAD_NAMES);
      const head =
        name?.closest<HTMLElement>(HEAD_ROWS) ?? name?.parentElement ?? null;
      if (head !== marked.head) unmark();
      if (head === null || name === null) return;
      const steps = scroll.box(arrows, holder);
      const box = scroll.box(head, holder);
      const named = scroll.box(name, holder);
      const room =
        steps.x +
        steps.width +
        GROUPS_APART -
        (box.x - (parseFloat(getComputedStyle(head).marginLeft) || 0));
      const lifted =
        parseFloat(head.style.getPropertyValue("--head-lift")) || 0;
      const unliftedTop = named.y + lifted;
      const wanted =
        unliftedTop + named.height / 2 - (steps.y + steps.height / 2);
      const clipTop = clippingTop(head, holder, scroll.box);
      const maxLift = Math.max(
        0,
        Math.min(unliftedTop, box.y + lifted) - clipTop,
      );
      const nextLift = `${Math.max(0, Math.min(Math.round(wanted), maxLift))}px`;
      const nextRoom = `${Math.max(0, room)}px`;
      if (head.style.getPropertyValue("--head-lift") !== nextLift)
        head.style.setProperty("--head-lift", nextLift);
      if (!head.hasAttribute("data-beside-steps"))
        head.setAttribute("data-beside-steps", "");
      if (head.getAttribute("data-tauri-drag-region") !== DRAGS)
        head.setAttribute("data-tauri-drag-region", DRAGS);
      if (head.style.getPropertyValue("--steps-room") !== nextRoom)
        head.style.setProperty("--steps-room", nextRoom);
      marked.head = head;
    };
    measure();
    const changes = new MutationObserver((records) => {
      if (
        records.some(
          (record) =>
            !(record.target instanceof Element) ||
            record.target.closest(
              "[data-terminal], [data-composer], textarea",
            ) === null,
        )
      )
        measure();
    });
    changes.observe(holder, { childList: true, subtree: true });
    const unwatched = scroll.resized(holder, measure);
    const rowUnwatched = scroll.resized(row, measure);
    return () => {
      changes.disconnect();
      unwatched();
      rowUnwatched();
      unmark();
    };
  }, [top, floating, scroll]);
};

function StepsOverPage(props: FocusedProps) {
  const top = useRef<HTMLDivElement | null>(null);
  useHeadBesideSteps(top, true);
  return (
    <div
      ref={top}
      data-pane-top=""
      data-tauri-drag-region={DRAGS}
      className={cx(PANE_TOP, OVER_THE_PAGE)}
    >
      <FocusedSteps {...props} />
    </div>
  );
}

function StepsAbove({ held, stepOf, onCommand, steps }: ShellProps) {
  if (steps === "in the bar") return null;
  return (
    <StepsOverPage
      held={held}
      stepOf={stepOf}
      onCommand={onCommand}
      printed={KEYED_STEPS}
    />
  );
}

const tabMenu = (
  workspace: Workspace,
  leaf: Leaf,
  tab: Subject,
  change: HeldTabs["change"],
): readonly MenuEntry[] => {
  const verb = (
    label: string,
    icon: IconName,
    keys: string | null,
    edit: (held: Workspace) => Workspace,
    allowed: boolean,
  ): MenuEntry => ({
    kind: "verb",
    label,
    icon,
    keys,
    enabled: allowed && edit(workspace) !== workspace,
    onSelect: () => change(edit),
  });
  return [
    verb(
      "Close tab",
      "x",
      printedFor("close-tab", "⌘"),
      (held) => closedIn(held, leaf.id, tab),
      true,
    ),
    verb(
      "Close others",
      "close_others",
      null,
      (held) => othersClosed(held, leaf.id, tab),
      true,
    ),
    verb(
      "Close to the right",
      "close_right",
      null,
      (held) => rightClosed(held, leaf.id, tab),
      true,
    ),
    verb(
      "Close all",
      "close_all",
      null,
      (held) => allClosed(held, leaf.id),
      leaf.tabs.length > 1,
    ),
  ];
};

const ownWindowFor = (tab: Subject): boolean =>
  tab.kind === "home" || tab.kind === "tendy";

const STRIP_CHROME_WIDTH = 36;

type PanePress = Extract<MenuItem, { readonly kind: "verb" }>;

function Pane(props: PaneProps) {
  const { leaf, many, focused, held, drag, stepOf, onCommand } = props;
  const { tabs } = held;
  const change = held.change;
  const hasStrip = many || leaf.tabs.length > 1;
  const key = `${many}`;
  const tabLabelsKey = leaf.tabs.map((tab) => tabs.labelOf(tab)).join("\0");
  const paneRef = useRef<HTMLElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  useHeadBesideSteps(topRef, !hasStrip);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const pressesRef = useRef<HTMLSpanElement | null>(null);
  const pressesWidths = useRef<Map<string, number>>(new Map());
  const [narrow, setNarrow] = useState(false);
  const scroll = useScroll();
  const [claimed, setClaimed] = useState(0);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!hasStrip || strip === null) return setNarrow(false);
    const measure = (): void => {
      const presses = pressesRef.current;
      if (presses !== null)
        pressesWidths.current.set(key, scroll.size(presses).width);
      const pressesWidth = pressesWidths.current.get(key);
      if (pressesWidth === undefined) return setNarrow(false);
      const tabEls = [
        ...strip.querySelectorAll<HTMLElement>(
          '[role="tablist"] [data-tab-id]',
        ),
      ];
      const tabsWidth =
        tabEls.reduce((sum, el) => sum + scroll.size(el).width, 0) +
        Math.max(0, tabEls.length - 1) * 2;
      const room = scroll.size(strip).width;
      setNarrow(
        room > 0 && tabsWidth + pressesWidth + STRIP_CHROME_WIDTH > room,
      );
    };
    measure();
    return scroll.resized(strip, measure);
  }, [hasStrip, narrow, key, tabLabelsKey, scroll]);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const shownKey = tabKey(leaf.active);
  const restoreTab = useRef(false);
  useLayoutEffect(() => {
    if (!restoreTab.current) return;
    restoreTab.current = false;
    focusPane(leaf.id, shownKey);
  }, [leaf.id, leaf.tabs, shownKey]);
  useLayoutEffect(() => {
    const row = tabsRef.current;
    if (row === null) return;
    const reveal = (): void => {
      const tab = row.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      if (tab !== null) scroll.revealAcross(tab, row);
    };
    reveal();
    return scroll.resized(row, reveal);
  }, [hasStrip, narrow, shownKey, tabLabelsKey, scroll]);
  const paneItems = useMemo(
    (): readonly PanePress[] =>
      many
        ? [
            {
              kind: "verb",
              label: "Close pane",
              icon: "x",
              keys: null,
              enabled: true,
              onSelect: () => change((held) => paneClosed(held, leaf.id)),
            },
          ]
        : [],
    [many, leaf.id, change],
  );
  const claim = useCallback(() => {
    setClaimed((count) => count + 1);
    return () => setClaimed((count) => count - 1);
  }, []);
  const paneMore = useMemo<PaneMore | null>(
    () =>
      hasStrip && narrow && paneItems.length > 0
        ? { items: paneItems, claim }
        : null,
    [hasStrip, narrow, paneItems, claim],
  );
  useEffect(() => {
    const pane = paneRef.current;
    if (held.archives === 0 || !focused || pane === null) return;
    const shown =
      pane.querySelector<HTMLElement>(
        '[data-pane-strip] [role="tab"][aria-selected="true"]',
      ) ?? pane.querySelector<HTMLElement>('[role="tabpanel"]');
    shown?.focus();
  }, [held.archives]);
  const begin = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tabElement = target.closest<HTMLElement>("[data-tab-id]");
    if (tabElement === null || target.closest("button") !== null) return;
    const tab = leaf.tabs.find(
      (each) => tabKey(each) === tabElement.dataset.tabId,
    );
    if (tab !== undefined)
      drag.begin(
        event,
        { tab, key: tabKey(tab), label: tabs.labelOf(tab), from: leaf.id },
        tabElement,
      );
  };
  return (
    <section
      ref={paneRef}
      tabIndex={-1}
      data-pane={leaf.id}
      data-pane-focused={focused ? "" : undefined}
      aria-label={tabs.labelOf(leaf.active)}
      className={cx(
        "relative flex min-h-0 min-w-0 flex-1 flex-col bg-paper",
        HEAD_BESIDE_STEPS,
        many && focused && "shadow-[inset_0_0_0_1px_var(--color-line-strong)]",
      )}
      onPointerDownCapture={() => {
        if (!focused) change((held) => focusedOn(held, leaf.id));
      }}
      onFocusCapture={(event) => {
        if (!focused && event.currentTarget.contains(event.target))
          change((held) => focusedOn(held, leaf.id));
      }}
    >
      <div
        ref={topRef}
        data-pane-top=""
        data-tauri-drag-region={DRAGS}
        className={cx(PANE_TOP, hasStrip ? OVER_THE_STRIP : OVER_THE_PAGE)}
      >
        {props.steps === "in the bar" ? null : (
          <PaneSteps
            stepTo={(delta) => stepOf(leaf, delta)}
            labelOf={tabs.labelOf}
            onStep={(delta) => {
              change((workspace) => focusedOn(workspace, leaf.id));
              onCommand({ kind: "history", delta });
            }}
            printed={KEYED_STEPS}
          />
        )}
        {hasStrip ? (
          <div
            ref={stripRef}
            data-pane-strip=""
            className={cx(
              "flex min-h-10 min-w-0 flex-1 items-end justify-between gap-x-2 pr-[14px]",
              narrow ? "flex-nowrap" : "flex-wrap",
            )}
            onPointerDown={begin}
          >
            <div
              ref={tabsRef}
              role="tablist"
              aria-label="Gardens and Tendies"
              onKeyDown={(event) => {
                if (
                  event.defaultPrevented ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.altKey ||
                  !(event.target instanceof HTMLElement) ||
                  !event.target.matches('[role="tab"]')
                )
                  return;
                const id = event.target.dataset.tabId;
                if (id === undefined) return;
                const tab = tabAfterKey(leaf, id, event.key);
                if (!tab) return;
                event.preventDefault();
                change((held) => activated(held, leaf.id, tab));
                focusPane(leaf.id, tabKey(tab));
              }}
              className="flex min-w-24 flex-auto items-end gap-[2px] overflow-x-auto [scrollbar-width:none]"
            >
              {leaf.tabs.map((tab) => (
                <PaneTab
                  key={tabKey(tab)}
                  tabId={tabKey(tab)}
                  label={tabs.labelOf(tab)}
                  icon={TAB_ICON[tab.kind]}
                  active={tabKey(tab) === tabKey(leaf.active)}
                  onSelect={() =>
                    change((held) => activated(held, leaf.id, tab))
                  }
                  onClose={
                    closable(tabs.workspace, tab)
                      ? () => {
                          restoreTab.current = !!tabsRef.current?.contains(
                            document.activeElement,
                          );
                          change((held) => closedIn(held, leaf.id, tab));
                        }
                      : null
                  }
                  menu={tabMenu(tabs.workspace, leaf, tab, change)}
                />
              ))}
            </div>
            {narrow || paneItems.length === 0 ? null : (
              <span
                ref={pressesRef}
                className={cx(
                  "ml-auto flex max-w-full flex-none flex-wrap justify-end gap-1",
                  ON_THE_TABS_LINE,
                )}
              >
                {paneItems.map((item) => (
                  <Press
                    key={item.label}
                    kind="ghost"
                    icon={item.icon}
                    onClick={item.onSelect}
                  >
                    {item.label}
                  </Press>
                ))}
              </span>
            )}
            {narrow && claimed === 0 && paneItems.length > 0 ? (
              <span
                data-pane-more=""
                className={cx("flex flex-none", ON_THE_TABS_LINE)}
              >
                <MenuButton
                  items={paneItems}
                  label="More for this pane"
                  width={240}
                  disabled={false}
                />
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <PaneMoreContext.Provider value={paneMore}>
        <PaneIdentity.Provider value={leaf.id}>
          <Panel {...props} shownTab={leaf.active} />
        </PaneIdentity.Provider>
      </PaneMoreContext.Provider>
    </section>
  );
}

function Divider({
  direction,
  onDrag,
  onEven,
}: {
  readonly direction: "row" | "column";
  readonly onDrag: (delta: number, across: number) => void;
  readonly onEven: () => void;
}) {
  const row = direction === "row";
  const [held, setHeld] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      data-held={held ? "" : undefined}
      className={cx(
        "relative z-[1] flex-none after:absolute after:content-['']",
        row
          ? "w-px cursor-col-resize after:inset-y-0 after:-left-[3px] after:w-[7px]"
          : "h-px cursor-row-resize after:inset-x-0 after:-top-[3px] after:h-[7px]",
        held ? "bg-ink" : "bg-line-strong",
      )}
      onDoubleClick={onEven}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const bounds =
          event.currentTarget.parentElement?.getBoundingClientRect();
        const across = row ? bounds?.width : bounds?.height;
        if (across === undefined || across <= 0) return;
        const pointer = event.pointerId;
        const handle = event.currentTarget;
        let last = row ? event.clientX : event.clientY;
        handle.setPointerCapture?.(pointer);
        setHeld(true);
        const move = (moved: PointerEvent) => {
          if (moved.pointerId !== pointer) return;
          moved.preventDefault();
          const now = row ? moved.clientX : moved.clientY;
          onDrag(now - last, across);
          last = now;
        };
        const release = () => {
          setHeld(false);
          handle.removeEventListener("lostpointercapture", release);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", finish);
          window.removeEventListener("pointercancel", finish);
        };
        const finish = (finished: PointerEvent) => {
          if (finished.pointerId === pointer) release();
        };
        handle.addEventListener("lostpointercapture", release);
        window.addEventListener("pointermove", move, { passive: false });
        window.addEventListener("pointerup", finish);
        window.addEventListener("pointercancel", finish);
      }}
    />
  );
}

type TreeProps = Omit<PaneProps, "leaf" | "focused"> & {
  readonly panes: Panes;
  readonly path: Path;
  readonly focusId: PaneId;
};

function PaneTree(props: TreeProps) {
  const { panes, path, focusId, held } = props;
  if (panes.kind === "leaf")
    return <Pane {...props} leaf={panes} focused={panes.id === focusId} />;
  const total = panes.children.reduce((sum, child) => sum + child.ratio, 0);
  const floor = panes.direction === "row" ? PANE_MIN_WIDTH : PANE_MIN_HEIGHT;
  return (
    <div
      className={cx(
        "flex min-h-0 min-w-0 flex-1",
        panes.direction === "row" ? "flex-row" : "flex-col",
      )}
      data-split={path.join(".")}
    >
      {panes.children.flatMap((child, index) => [
        <div
          key={`part-${index}`}
          className="flex min-h-0 min-w-0 basis-0"
          style={{ flexGrow: child.ratio }}
        >
          <PaneTree {...props} panes={child.node} path={[...path, index]} />
        </div>,
        ...(index === panes.children.length - 1
          ? []
          : [
              <Divider
                key={`divider-${index}`}
                direction={panes.direction}
                onDrag={(delta, across) =>
                  held.change((workspace) =>
                    adjusted(
                      workspace,
                      path,
                      index,
                      (delta / across) * total,
                      Math.min(
                        (floor / across) * total,
                        total / panes.children.length,
                      ),
                    ),
                  )
                }
                onEven={() =>
                  held.change((workspace) => evened(workspace, path))
                }
              />,
            ]),
      ])}
    </div>
  );
}

const dropped = (
  workspace: Workspace,
  drop: DragDrop,
): Workspace | "narrow" => {
  const { target, dragged } = drop;
  if (target === null) return workspace;
  const moving = { tab: dragged.tab, from: dragged.from };
  if (target.kind === "into")
    return movedInto(workspace, moving, target.pane, null);
  if (target.kind === "tab") {
    const before =
      leafIn(workspace, target.pane)?.tabs.find(
        (tab) => tabKey(tab) === target.before,
      ) ?? null;
    return movedInto(workspace, moving, target.pane, before);
  }
  const splitting = splitWith(
    workspace,
    target.pane,
    target.edge,
    moving,
    roomOf(target.pane),
  );
  return splitting.kind === "split" ? splitting.workspace : "narrow";
};

const treeRowAt = (
  target: Element,
): { readonly tendy: TendyId; readonly row: HTMLElement } | null => {
  const row = target.closest<HTMLElement>("[data-garden]");
  if (row === null || target.closest("button") !== null) return null;
  const parsed = TendyId.parse(row.dataset.garden ?? "");
  return parsed.kind === "id" ? { tendy: parsed.id, row } : null;
};

export const SAFE_EDGES = `pt-[var(--safe-area-inset-top)] pr-[var(--safe-area-inset-right)] ${SAFE_BOTTOM} pl-[var(--safe-area-inset-left)]`;

function OnePane(props: ShellProps & { readonly shown: Subject }) {
  const { shown } = props;
  return (
    <div
      className={cx(
        "relative flex h-full min-h-0 flex-1 flex-col bg-paper text-ink",
        HEAD_BESIDE_STEPS,
      )}
      data-layout="one"
    >
      <StepsAbove {...props} />
      <Panel {...props} shownTab={shown} />
    </div>
  );
}

function Beside(props: ShellProps & { readonly shown: Subject | null }) {
  const { shown } = props;
  return (
    <div
      className="flex h-full min-h-0 flex-1 bg-paper text-ink"
      data-layout="beside"
    >
      <div className="relative flex w-[380px] flex-none flex-col border-r border-line">
        <Panel {...props} shownTab={HOME} />
      </div>
      <div
        className={cx(
          "relative flex min-w-0 flex-1 flex-col",
          HEAD_BESIDE_STEPS,
        )}
      >
        <StepsAbove {...props} />
        {shown === null ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <EmptyState icon="sprout">Open a Tendy from the list.</EmptyState>
          </div>
        ) : (
          <Panel {...props} shownTab={shown} />
        )}
      </div>
    </div>
  );
}

function Wash({ target }: { readonly target: Washed }) {
  const wash = washRectOf(target);
  return (
    <div
      data-drop-target={target.kind === "edge" ? target.edge : "into"}
      className="pointer-events-none fixed z-[var(--z-drag)] flex items-start justify-center rounded-pane border border-line-strong bg-selection p-3"
      style={{
        left: wash.left,
        top: wash.top,
        width: wash.width,
        height: wash.height,
      }}
    >
      <span className="rounded-press px-2 py-[3px] text-meta font-medium text-ink floating">
        {dropWords(target)}
      </span>
    </div>
  );
}

export function GardenShell(props: ShellProps) {
  const { held, onWindow, onNotice } = props;
  const { workspace } = held.tabs;
  const root = useRef<HTMLDivElement | null>(null);
  const focusedTab = focusedLeaf(workspace).active;
  const [last, setLast] = useState<TendyId | null>(held.left);
  if (focusedTab.kind === "tendy" && focusedTab.tendy !== last)
    setLast(focusedTab.tendy);
  const lastIn = leaves(workspace.panes).some((leaf) =>
    leaf.tabs.some((tab) => tab.kind === "tendy" && tab.tendy === last),
  )
    ? last
    : null;
  const drag = usePaneDrag(root, (drop) => {
    if (drop.outside) {
      if (drop.dragged.from !== null && ownWindowFor(drop.dragged.tab))
        onWindow(drop.dragged.tab, drop.dragged.from);
      return;
    }
    const next = dropped(workspace, drop);
    if (next === "narrow") return onNotice(NARROW_WORDS);
    held.change(() => next);
  });
  const rowDown = useRef((_event: PointerEvent) => {});
  rowDown.current = (event) => {
    const at =
      event.target instanceof Element && root.current !== null
        ? treeRowAt(event.target)
        : null;
    if (at === null) return;
    const tab: Subject = { kind: "tendy", tendy: at.tendy };
    drag.begin(
      event,
      { tab, key: tabKey(tab), label: held.tabs.labelOf(tab), from: null },
      at.row,
    );
  };
  const swallows = useRef<() => boolean>(() => false);
  swallows.current = drag.swallowsClick;
  useEffect(() => {
    const down = (event: PointerEvent) => rowDown.current(event);
    const click = (event: MouseEvent) => {
      if (!swallows.current()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("click", click, true);
    };
  }, []);
  const all = leaves(workspace.panes);
  const shown = shownIn(workspace, props.layout);
  if (shown.kind === "one")
    return (
      <ListingKept current={lastIn}>
        <OnePane {...props} shown={shown.shown} />
      </ListingKept>
    );
  if (shown.kind === "beside")
    return (
      <ListingKept current={lastIn}>
        <Beside {...props} shown={shown.shown} />
      </ListingKept>
    );
  return (
    <div
      ref={root}
      className="relative flex h-full min-h-0 flex-1 flex-col bg-paper text-ink"
    >
      <ListingKept current={lastIn}>
        <PaneTree
          {...props}
          panes={workspace.panes}
          path={[]}
          focusId={focusedLeaf(workspace).id}
          many={all.length > 1}
          drag={drag}
        />
      </ListingKept>
      {drag.target?.kind === "tab" ? (
        <div
          data-drop-target="tab"
          className="pointer-events-none fixed z-[var(--z-drag)] rounded-full bg-accent"
          style={{
            left: drag.target.line.left,
            top: drag.target.line.top,
            width: drag.target.line.width,
            height: drag.target.line.height,
          }}
        />
      ) : null}
      {drag.target === null || drag.target.kind === "tab" ? null : (
        <Wash target={drag.target} />
      )}
      {drag.ghost === null ? null : (
        <div
          data-drag-ghost=""
          className="pointer-events-none fixed z-[var(--z-drag)] flex items-center gap-[6px] rounded-press border border-line-strong px-2 py-1 text-ui text-ink floating"
          style={{ left: drag.ghost.at.x + 12, top: drag.ghost.at.y - 40 }}
        >
          <Icon name={TAB_ICON[drag.ghost.kind]} size={13} />
          {drag.ghost.label}
        </div>
      )}
    </div>
  );
}
