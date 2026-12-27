import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";

import type { Part } from "../../../../../../packages/kit/src/index";
import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection";
import { JobSection } from "../../../../../../packages/kit/src/parts/jobsection/jobsection";
import { LookSection } from "../../../../../../packages/kit/src/parts/looksection/looksection";
import { MachinesSection } from "../../../../../../packages/kit/src/parts/machinessection/machinessection";
import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection";
import { SafetySection } from "../../../../../../packages/kit/src/parts/safetysection/safetysection";
import { SecretsSection } from "../../../../../../packages/kit/src/parts/secretssection/secretssection";
import { SettingsPage } from "../../../../../../packages/kit/src/parts/settingspage/settingspage";
import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection";
import { ToolkitJobs } from "../../../../../../packages/kit/src/parts/toolkitjobs/toolkitjobs";
import { UpdatesSection } from "../../../../../../packages/kit/src/parts/updatessection/updatessection";
import {
  JobId,
  tendJobId,
  tendJobOf,
  type ListedJob,
  type SettingId,
  type TendJob,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { cx, Icon, type IconName } from "../../../kit/icons";
import type { Size } from "../../../kit/measure";
import { usePairedApp, useReach, type ThisPhone } from "../../../kit/offered";
import { navRowClass } from "../../../kit/primitives";
import { useShowsMore } from "../../../kit/shows-more";
import { SearchBox } from "../../../kit/search-box";
import { useTimers, type Timers } from "../../../kit/timers";
import {
  FindingContext,
  useFindingScope,
  useFindingTally,
} from "../../../settings/finding";
import { ThisPhoneSection } from "../../../phone/this-phone";
import { Eyebrow, GROUP, GROUPS, SettingsCard } from "../../../settings/group";
import {
  useScroll,
  useSizeOf,
  type RevealWay,
  type Scroll,
} from "../../../transcript/scroll";
import { isPhoneJob } from "../../../../../../packages/protocol/src/phone";
import {
  AT_THE_TOP,
  GARDENS_SECTION,
  keepersOf,
  openedFor,
  SETTINGS_GARDEN,
  THIS_PHONE,
  useSettingsPort,
  type Keepers,
  type OpensAt,
  type SectionKey,
} from "../../settings-port";
import {
  HOME_NAME,
  homeOf,
  type Palette,
} from "../../../../../../packages/view/src/index";
import { Leaf, LEAF_INK } from "../../../kit/leaf";
import {
  GARDEN_IN_VIEW,
  helpersOf,
  LiveData,
  useLive,
  waitersIn,
  whoIn,
} from "../../live";
import { WAITING_ON_YOU } from "../../../shipped/garden";
import { Corner, useBubble, type Bubble } from "../tendy/tendy";
import { besideOf, CLOSED, type Kept as KeptBubble } from "../tendy/sizes";
import { drawn, type Given } from "../drawing";
import {
  jobIconOf,
  jobNameOf,
  useHomeListing,
  useJobsKnown,
} from "../jobsection/jobsection";
import { FromLive, Refused, type SettingsAt } from "../settingrow/settingrow";
import { ReadAgainRefused } from "../gardensettings/gardensettings";
import {
  Elsewhere,
  HomeHeard,
  HomeShownBy,
  type OpenPort,
} from "../settings/opened";
import { LANDS, WaitsAt } from "./settings-section";

type Entry = {
  readonly key: SectionKey;
  readonly words: string;
  readonly icon: IconName;
};

type JobEntry = Entry & { readonly job: JobId };

const OLD_SECTIONS: readonly {
  readonly part: Part;
  readonly entry: Entry;
  readonly job: TendJob;
}[] = [
  {
    part: SignInsSection,
    entry: { key: "signins", words: "Sign-ins", icon: "person" },
    job: "models",
  },
  {
    part: SecretsSection,
    entry: { key: "secrets", words: "Secrets", icon: "key" },
    job: "gardens",
  },
  {
    part: SafetySection,
    entry: { key: "safety", words: "Safety", icon: "shield" },
    job: "safety",
  },
  {
    part: GardensSection,
    entry: { key: "gardens", words: "Gardens", icon: "sprout" },
    job: "gardens",
  },
  {
    part: MachinesSection,
    entry: { key: "machines", words: "Machines", icon: "monitor" },
    job: "machines",
  },
  {
    part: PhoneSection,
    entry: { key: "phone", words: "Phone", icon: "phone" },
    job: "machines",
  },
  {
    part: LookSection,
    entry: { key: "look", words: "Look and keys", icon: "eye" },
    job: "look",
  },
  {
    part: UpdatesSection,
    entry: { key: "updates", words: "Updates", icon: "download" },
    job: "look",
  },
];

const SETTINGS_TITLE = "Settings";

const WAITS_WORDS = "waits on you";

const SETTINGS_ENTRY: Entry = {
  key: SETTINGS_GARDEN,
  words: SETTINGS_TITLE,
  icon: "settings",
};

const SETTINGS_SUB =
  "These are Home's settings, and every garden starts from them. Tendies change them for you, and you can change any of them by hand.";

const placedAt = (first: OpensAt, keys: readonly SectionKey[]): SectionKey => {
  switch (first.kind) {
    case "top":
      return keys[0]!;
    case "section":
      return first.section;
    case "garden":
      return GARDENS_SECTION;
  }
};

const sectionOf = (first: OpensAt, keys: readonly SectionKey[]): SectionKey => {
  const at = placedAt(first, keys);
  return keys.includes(at) ? at : keys[0]!;
};

const heldOf = (first: OpensAt, keys: readonly SectionKey[]): Held => {
  if (first.kind === "garden") return { kind: "garden", garden: first.garden };
  return { kind: "section", section: sectionOf(first, keys) };
};

const heldAtOpen = (
  first: OpensAt,
  keys: readonly SectionKey[],
): Held | null =>
  first.kind !== "garden" && sectionOf(first, keys) === keys[0]
    ? null
    : heldOf(first, keys);

const shownOf = (
  section: SectionKey,
  garden: TendyId,
  home: TendyId,
): OpensAt =>
  section === GARDENS_SECTION && garden !== home
    ? { kind: "garden", garden }
    : { kind: "section", section };

const placeOf = (opening: OpensAt): string => {
  switch (opening.kind) {
    case "top":
      return "";
    case "section":
      return opening.section;
    case "garden":
      return opening.garden;
  }
};

const sameOpensAt = (one: OpensAt, other: OpensAt): boolean =>
  one.kind === other.kind && placeOf(one) === placeOf(other);

const sectionAt = (
  page: HTMLElement,
  section: SectionKey,
): HTMLElement | null =>
  page.querySelector<HTMLElement>(
    `[data-settings-section="${CSS.escape(section)}"]`,
  );

const HEADING_BAND_PX = 96;

const keyIn =
  (keys: readonly SectionKey[]) =>
  (section: HTMLElement | undefined): SectionKey | null =>
    keys.find((key) => key === section?.dataset["settingsSection"]) ?? null;

const inView = (
  scroll: Scroll,
  page: HTMLElement,
  keys: readonly SectionKey[],
): SectionKey | null => {
  const namedOf = keyIn(keys);
  const drawn = [
    ...page.querySelectorAll<HTMLElement>("[data-settings-section]"),
  ];
  const at = scroll.position(page);
  if (at >= scroll.end(page)) return namedOf(drawn.at(-1));
  const reached = drawn.filter(
    (section) => scroll.box(section, page).y <= at + HEADING_BAND_PX,
  );
  if (reached.length === 0 && keys[0] === SETTINGS_GARDEN)
    return SETTINGS_GARDEN;
  return namedOf(reached.at(-1));
};

const RAIL_COLUMN = "contents @min-[720px]/settings:block [grid-area:rail]";

const RAIL = cx(
  "sticky -top-6 z-[1] -mx-5 bg-ground px-5 py-1.5 [grid-area:rail]",
  "@min-[720px]/settings:top-0 @min-[720px]/settings:mx-0 @min-[720px]/settings:bg-transparent @min-[720px]/settings:p-0",
);

const RAIL_ROWS =
  "m-0 -mx-2 flex list-none gap-1 overflow-x-auto scroll-px-8 px-0 py-0.5 shows-more-x [scrollbar-width:none] touch:-mx-3 @min-[720px]/settings:mx-0 @min-[720px]/settings:flex-col @min-[720px]/settings:overflow-visible @min-[720px]/settings:py-0";

const FRAMED = cx(
  "grid max-w-[1120px] grid-cols-[minmax(0,1fr)] gap-y-3 [grid-template-areas:'head'_'rail'_'body']",
  "@min-[720px]/settings:grid-cols-[16rem_minmax(0,1fr)] @min-[720px]/settings:grid-rows-[auto_1fr] @min-[720px]/settings:gap-x-8 @min-[720px]/settings:gap-y-6 @min-[720px]/settings:[grid-template-areas:'rail_head'_'rail_body']",
);

function Rail({
  entries,
  waiting,
  current,
  onGo,
}: {
  readonly entries: readonly Entry[];
  readonly waiting: (key: SectionKey) => Palette | null;
  readonly current: SectionKey | null;
  readonly onGo: (key: SectionKey) => void;
}) {
  const scroll = useScroll();
  const row = useShowsMore<HTMLUListElement>();
  useLayoutEffect(() => {
    const list = row.seen.current;
    const press = list?.querySelector<HTMLElement>("[aria-current]") ?? null;
    if (list !== null && press !== null) scroll.revealAcross(press, list);
  }, [current, scroll, row.seen]);
  return (
    <div className={RAIL_COLUMN}>
      <nav aria-label="Settings sections" className={RAIL}>
        <ul ref={row.ref} className={RAIL_ROWS}>
          {entries.map(({ key, words, icon }) => {
            const waits = waiting(key);
            return (
              <li key={key} className="flex-none">
                <button
                  type="button"
                  aria-current={key === current ? "location" : undefined}
                  aria-description={waits === null ? undefined : WAITS_WORDS}
                  className={cx(
                    navRowClass("page"),
                    "min-h-9 gap-2.5 px-3",
                    key === current
                      ? "bg-selected font-semibold [&_svg]:text-accent-text"
                      : "hover:bg-hover hover:text-ink",
                  )}
                  onClick={() => onGo(key)}
                >
                  <RailGlyph icon={icon} waits={waits} />
                  {words}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function RailGlyph({
  icon,
  waits,
}: {
  readonly icon: IconName;
  readonly waits: Palette | null;
}) {
  if (waits === null) return <Icon name={icon} size={16} />;
  return (
    <Leaf
      glyph={icon}
      current={false}
      look="waits"
      palette={waits}
      ink={LEAF_INK[waits]}
    />
  );
}

type Watch = {
  readonly page: Ref<HTMLDivElement>;
  readonly onScroll: () => void;
  readonly onTouched: () => void;
};

function SettingsHead({
  reading,
  title,
  sub,
  find,
}: {
  readonly title: string;
  readonly sub: string | null;
  readonly find: ReactNode;
  readonly reading: boolean;
}) {
  return (
    <header className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3">
      <div className="grid min-w-0 flex-[1_1_16rem] grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1">
        <h1 className="m-0 min-w-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">
          {title}
        </h1>
        {sub === null ? null : (
          <p className="col-span-full row-start-2 m-0 text-meta text-muted">
            {sub}
          </p>
        )}
        {reading && (
          <span
            role="status"
            className="col-start-2 row-start-1 min-w-0 truncate text-meta text-muted"
          >
            Reading Home's settings.
          </span>
        )}
      </div>
      {find}
    </header>
  );
}

type Find = {
  readonly finding: string;
  readonly onFind: (finding: string) => void;
};

function FindField({ finding, onFind }: Find) {
  const cleared = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Escape" || finding === "") return;
    event.preventDefault();
    event.stopPropagation();
    onFind("");
  };
  return (
    <SearchBox
      label="Search settings"
      placeholder="Search settings"
      width="w-full bg-card min-h-9 @min-[720px]/settings:w-[260px] touch:[&_input]:text-touch"
      value={finding}
      onChange={onFind}
      onKeyDown={cleared}
    />
  );
}

type Seat = {
  readonly keeper: TendyId;
  readonly shown: (keeper: TendyId) => () => void;
};

const SETTINGS_BUBBLE = "tend.settings.bubble";

const folded = (): KeptBubble => CLOSED;

const ROWS_LEAST_PX = 720;

const roomFor = (kept: KeptBubble, pane: Size): number => {
  const beside = besideOf(kept, pane);
  return pane.width - beside >= ROWS_LEAST_PX ? beside : 0;
};

function Seated({
  seat,
  pane,
  bubble,
}: {
  readonly seat: Seat;
  readonly pane: Size;
  readonly bubble: Bubble;
}) {
  const { keeper, shown } = seat;
  useLayoutEffect(() => shown(keeper), [shown, keeper]);
  return <Corner tendy={keeper} pane={pane} bubble={bubble} />;
}

function KeptBy({
  seat,
  children,
}: {
  readonly seat: Seat | null;
  readonly children: ReactNode;
}) {
  const scroll = useScroll();
  const [held, setHeld] = useState<HTMLDivElement | null>(null);
  const pane = useSizeOf(held, scroll.size);
  const bubble = useBubble(SETTINGS_BUBBLE, folded);
  const room = seat === null ? 0 : roomFor(bubble.keptIn(pane), pane);
  return (
    <div
      ref={setHeld}
      style={room === 0 ? undefined : { paddingRight: room }}
      data-beside-tendy={room === 0 ? "face" : "bubble"}
      className="relative flex min-h-0 w-full flex-1 has-[[data-tendy-corner]]:[&>[data-settings]]:pb-24 data-[beside-tendy=face]:has-[[data-tendy-corner]]:[&>[data-settings]]:pr-20"
    >
      {children}
      {seat === null ? null : (
        <Seated key={seat.keeper} seat={seat} pane={pane} bubble={bubble} />
      )}
    </div>
  );
}

function SettingsFrame({
  reading = false,
  title,
  sub,
  rail,
  watch,
  find,
  seat,
  children,
}: {
  readonly title: string;
  readonly sub: string | null;
  readonly rail: ReactNode;
  readonly reading?: boolean;
  readonly watch: Watch | null;
  readonly find: Find | null;
  readonly seat: Seat | null;
  readonly children: ReactNode;
}) {
  const touched = watch?.onTouched;
  const page = (
    <div
      ref={watch?.page}
      data-settings=""
      className="relative min-h-0 w-full flex-1 overflow-y-auto [overflow-anchor:none] px-5 py-6 @container/settings finds-settings"
      onScroll={watch?.onScroll}
      onWheel={touched}
      onTouchStart={touched}
      onPointerDown={touched}
      onKeyDown={touched}
    >
      <div
        data-settings-top=""
        className={cx(
          "mx-auto w-full scroll-mt-6",
          rail === null ? "flex max-w-reading flex-col gap-5" : FRAMED,
        )}
      >
        <div className="min-w-0 [grid-area:head]">
          <SettingsHead
            reading={reading}
            title={title}
            sub={sub}
            find={find === null ? null : <FindField {...find} />}
          />
        </div>
        {rail}
        <div
          data-settings-measure=""
          className="flex min-w-0 flex-col gap-5 [grid-area:body]"
        >
          {children}
        </div>
      </div>
    </div>
  );
  return <KeptBy seat={seat}>{page}</KeptBy>;
}

const LIT_MS = 1600;

const SETTLED_MS = 300;

const lit = (row: HTMLElement, timers: Timers): (() => void) => {
  row.setAttribute("data-landed", "");
  const timer = timers.setTimeout(
    () => row.removeAttribute("data-landed"),
    LIT_MS,
  );
  return () => timers.clearTimeout(timer);
};

const rowIn = (
  place: HTMLElement | null,
  lands: SettingId,
): HTMLElement | null =>
  place?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(lands)}"]`) ??
  null;

function ThisPhoneGroup({
  phone,
  lands,
}: {
  readonly phone: ThisPhone;
  readonly lands: SettingId | null;
}) {
  const heading = useId();
  const scope = useFindingScope();
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (lands === null) return;
    const row = rowIn(group.current, lands);
    if (row === null) return;
    const target =
      row.querySelector<HTMLElement>("button, select, [role=switch]") ?? row;
    if (target === row) row.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [lands]);
  return (
    <div
      ref={group}
      data-settings-section={THIS_PHONE}
      hidden={scope.hidden}
      className={cx(GROUP, LANDS)}
    >
      <Eyebrow
        level="h2"
        id={heading}
        name={phone.words.title}
        note={null}
        press={null}
      />
      <FindingContext.Provider value={scope.within}>
        <SettingsCard>
          <ThisPhoneSection phone={phone} />
        </SettingsCard>
      </FindingContext.Provider>
    </div>
  );
}

function OwnSettings({
  title,
  phone,
  lands,
}: {
  readonly title: string;
  readonly phone: ThisPhone;
  readonly lands: SettingId | null;
}) {
  const card = useRef<HTMLDivElement>(null);
  const timers = useTimers();
  useLayoutEffect(() => {
    if (lands === null) return;
    const row = rowIn(card.current, lands);
    if (row === null) return;
    row.scrollIntoView?.({ block: "nearest" });
    return lit(row, timers);
  }, [lands, timers]);
  return (
    <SettingsFrame
      title={title}
      sub={null}
      rail={null}
      watch={null}
      find={null}
      seat={null}
    >
      <div ref={card} className="contents">
        <ThisPhoneGroup phone={phone} lands={lands} />
      </div>
    </SettingsFrame>
  );
}

type Kept = { readonly row: HTMLElement; readonly offset: number };

const shownRow = (scroll: Scroll, row: HTMLElement): boolean =>
  row.isConnected && scroll.place(row).height > 0;

const keptAt = (scroll: Scroll, page: HTMLElement): Kept | null => {
  const at = scroll.position(page);
  if (at <= 0) return null;
  // Anchor the setting the person is editing, even if its top is offscreen.
  // Anchoring the next row instead moves the page by the height of every
  // control that opens or closes inside the editor.
  for (const row of page.querySelectorAll<HTMLElement>(
    "[data-settings-section], [data-setting]",
  )) {
    if (!shownRow(scroll, row)) continue;
    const { y, height } = scroll.box(row, page);
    if (y >= at || (row.hasAttribute("data-setting") && y + height > at))
      return { row, offset: y - at };
  }
  return null;
};

type Held =
  | { readonly kind: "section"; readonly section: SectionKey }
  | { readonly kind: "garden"; readonly garden: TendyId }
  | { readonly kind: "row"; readonly id: SettingId };

const NOTHING_FOUND = (finding: string): string =>
  `No setting matches “${finding}”.`;

function SectionedPage({
  title,
  entries,
  first,
  lands,
  asked,
  at,
  onShown,
  seats,
  onYou,
  children,
}: {
  readonly title: string;
  readonly entries: readonly Entry[];
  readonly first: OpensAt;
  readonly lands: SettingId | null;
  readonly asked: number;
  readonly at: SettingsAt;
  readonly onShown: (shown: OpensAt) => void;
  readonly seats: Keepers;
  readonly onYou: ReactNode;
  readonly children: ReactNode;
}) {
  const live = useLive();
  const phone = usePairedApp();
  const home = at.facts.home;
  const { listing, again } = useHomeListing(at);
  const read = at.places.rowAtOf(at.facts.home).garden.readPicks;
  const machines = at.facts.machines;
  useLayoutEffect(() => {
    if (phone || listing.kind !== "reading") return;
    for (const machine of machines) read.preload?.(machine.value);
  }, [phone, listing.kind, read, machines]);

  const keepers = useMemo(
    () => keepersOf(live.data, phone),
    [live.data, phone],
  );
  const shared = keepers.shared;
  const shown = useMemo(
    () =>
      seats.kind === "none" || shared === null
        ? entries
        : [SETTINGS_ENTRY, ...entries],
    [seats.kind, shared, entries],
  );
  const keys = useMemo(() => shown.map((entry) => entry.key), [shown]);
  const keysNow = useRef(keys);
  keysNow.current = keys;
  const opened = useRef(openedFor(first) ?? home);
  const reported = useRef<OpensAt>(first);
  const scroll = useScroll();
  const pageRef = useRef<HTMLDivElement | null>(null);
  const report = (shown: OpensAt): void => {
    if (sameOpensAt(reported.current, shown)) return;
    reported.current = shown;
    onShown(shown);
  };
  const timers = useTimers();
  const held = useRef<Held | null>(
    lands === null ? heldAtOpen(first, keys) : { kind: "row", id: lands },
  );
  const lighted = useRef(false);
  const top = keys[0];
  const [current, setCurrent] = useState<SectionKey>(() =>
    sectionOf(first, keys),
  );
  const [seated, setSeated] = useState<SectionKey>(() =>
    sectionOf(first, keys),
  );
  const settling = useRef<unknown>(null);
  const seat = useCallback(
    (key: SectionKey, when: "now" | "settled"): void => {
      if (settling.current !== null) timers.clearTimeout(settling.current);
      settling.current = null;
      if (when === "now") return setSeated(key);
      settling.current = timers.setTimeout(() => {
        settling.current = null;
        setSeated(key);
      }, SETTLED_MS);
    },
    [timers],
  );
  useEffect(
    () => () => {
      if (settling.current !== null) timers.clearTimeout(settling.current);
    },
    [timers],
  );
  const [finding, setFinding] = useState("");
  const found = finding.trim();
  const searching = found !== "";
  const light = (row: HTMLElement): void => {
    if (lighted.current) return;
    lighted.current = true;
    lit(row, timers);
  };
  const reveal = useCallback(
    (way: RevealWay): void => {
      const page = pageRef.current;
      const at = held.current;
      if (page === null || at === null) return;
      if (at.kind === "row") {
        const row = page.querySelector<HTMLElement>(
          `[data-setting="${CSS.escape(at.id)}"]`,
        );
        if (row === null) return;
        scroll.reveal(row, "glide");
        const section = keyIn(keysNow.current)(
          row.closest<HTMLElement>("[data-settings-section]") ?? undefined,
        );
        if (section !== null) {
          setCurrent(section);
          seat(section, "now");
        }
        return light(row);
      }
      const target =
        at.kind === "garden"
          ? (page.querySelector<HTMLElement>(
              `[data-garden-settings="${CSS.escape(at.garden)}"]`,
            ) ?? sectionAt(page, GARDENS_SECTION))
          : at.section === top
            ? page.querySelector<HTMLElement>("[data-settings-top]")
            : sectionAt(page, at.section);
      if (target !== null) scroll.reveal(target, way);
    },
    [scroll, top, seat],
  );
  const kept = useRef<Kept | null>(null);
  const answered = useRef(asked);
  useLayoutEffect(() => {
    if (answered.current === asked) return;
    answered.current = asked;
    const at = sectionOf(first, keysNow.current);
    opened.current = openedFor(first) ?? home;
    reported.current = first;
    held.current =
      lands === null
        ? heldOf(first, keysNow.current)
        : { kind: "row", id: lands };
    lighted.current = false;
    setFinding("");
    setCurrent(at);
    seat(at, "now");
    reveal("glide");
  }, [asked, first, lands, home, reveal, seat]);
  useLayoutEffect(() => {
    const measure =
      pageRef.current?.querySelector<HTMLElement>("[data-settings-measure]") ??
      null;
    const hold = (): void => {
      if (held.current !== null) return reveal("jump");
      const page = pageRef.current;
      const was = kept.current;
      if (page !== null && was !== null && shownRow(scroll, was.row)) {
        const top = scroll.box(was.row, page).y - was.offset;
        scroll.move(page, top);
      }
    };
    hold();
    return measure === null ? undefined : scroll.resized(measure, hold);
  }, [reveal, scroll, searching]);
  const goTo = (key: SectionKey): void => {
    held.current = { kind: "section", section: key };
    setCurrent(key);
    seat(key, "now");
    // The destination may be hidden. Let the layout effect reveal it after clearing the filter.
    if (searching) setFinding("");
    else reveal("glide");
    report(shownOf(key, opened.current, home));
  };
  const scrolled = (): void => {
    const page = pageRef.current;
    // A rail press already reported its destination. Scrolling past a
    // section on the way there must not reopen it or refresh its catalog.
    if (page === null || held.current !== null) return;
    kept.current = keptAt(scroll, page);
    const key = inView(scroll, page, keys);
    if (key === null) return;
    setCurrent(key);
    seat(key, "settled");
    report(shownOf(key, opened.current, home));
  };
  const watch: Watch = {
    page: pageRef,
    onScroll: scrolled,
    onTouched: () => {
      held.current = null;
      if (pageRef.current) kept.current = keptAt(scroll, pageRef.current);
    },
  };
  const tally = useFindingTally(found);
  const keeper = searching && shared !== null ? shared : keepers.at(seated);
  const waiters = useMemo(() => new Set(waitersIn(live)), [live]);
  const waits = (id: TendyId) =>
    waiters.has(id) ||
    helpersOf(live.data, id).some((helper) => waiters.has(helper));
  const waiting = (key: SectionKey): Palette | null => {
    const keeps = keepers.marked(key);
    return keeps === null || !waits(keeps)
      ? null
      : (whoIn(live.data, keeps)?.palette ?? null);
  };
  const waitsAt = (section: SectionKey): ReactNode => {
    const keeps = keepers.marked(section);
    return keeps === null ? null : (
      <LiveData
        key={keeps}
        live={{ ...live, here: keeps, inView: GARDEN_IN_VIEW }}
      >
        {onYou}
      </LiveData>
    );
  };
  const seating = seats.kind === "none" ? null : seats;
  return (
    <SettingsFrame
      reading={listing.kind === "reading"}
      title={title}
      sub={SETTINGS_SUB}
      rail={
        <Rail
          entries={shown}
          waiting={waiting}
          current={searching ? null : current}
          onGo={goTo}
        />
      }
      watch={watch}
      find={{ finding, onFind: setFinding }}
      seat={
        seating === null || keeper === null
          ? null
          : { keeper, shown: seating.shown }
      }
    >
      {seating === null ? null : waitsAt(SETTINGS_GARDEN)}
      {searching && tally.found === 0 ? (
        <p
          role="status"
          data-nothing-found=""
          className="m-0 text-meta text-muted"
        >
          {NOTHING_FOUND(found)}
        </p>
      ) : null}
      <FindingContext.Provider value={tally.within}>
        <WaitsAt.Provider value={seating === null ? null : waitsAt}>
          <div className={GROUPS}>
            <HomeHeard />
            {listing.kind === "refused" ? <Refused why={listing.why} /> : null}
            <ReadAgainRefused name={HOME_NAME} why={again} />
            <HomeShownBy.Provider value="by the page">
              {children}
            </HomeShownBy.Provider>
          </div>
        </WaitsAt.Provider>
      </FindingContext.Provider>
    </SettingsFrame>
  );
}

function PhoneSettings({
  phone,
  port,
  entries,
  onYou,
  children,
}: {
  readonly phone: ThisPhone;
  readonly port: OpenPort;
  readonly entries: readonly JobEntry[];
  readonly onYou: ReactNode;
  readonly children: ReactNode;
}) {
  const home = homeOf(useLive().data);
  if (home === null || children === null)
    return (
      <OwnSettings title={SETTINGS_TITLE} phone={phone} lands={port.lands} />
    );
  const shown: readonly Entry[] = [
    { key: THIS_PHONE, words: phone.words.title, icon: "phone" },
    ...entries,
  ];
  const keys = shown.map((entry) => entry.key);
  return (
    <FromLive>
      {(at) => (
        <SectionedPage
          title={SETTINGS_TITLE}
          entries={shown}
          first={
            keys.includes(placedAt(port.opensAt, keys))
              ? port.opensAt
              : AT_THE_TOP
          }
          lands={port.lands}
          asked={port.asked}
          at={at}
          onShown={port.onShown}
          seats={port.keepers}
          onYou={onYou}
        >
          <ThisPhoneGroup phone={phone} lands={port.lands} />
          {children}
        </SectionedPage>
      )}
    </FromLive>
  );
}

type EntriesWith = (
  listed: readonly ListedJob[],
  updates: boolean,
) => readonly JobEntry[];

type Only = (keys: readonly SectionKey[] | "every") => ReactNode;

function OneColumn({ children }: { readonly children: ReactNode }) {
  return (
    <SettingsFrame
      title={SETTINGS_TITLE}
      sub={SETTINGS_SUB}
      rail={null}
      watch={null}
      find={null}
      seat={null}
    >
      {children}
    </SettingsFrame>
  );
}

function ListedPage({
  at,
  port,
  entriesWith,
  only,
  onYou,
}: {
  readonly at: SettingsAt;
  readonly port: OpenPort;
  readonly entriesWith: EntriesWith;
  readonly only: Only;
  readonly onYou: ReactNode;
}) {
  const known = useJobsKnown(at);
  const entries = entriesWith(known, port.updates !== null);
  if (entries.length < 2) return <OneColumn>{only("every")}</OneColumn>;
  return (
    <SectionedPage
      title={SETTINGS_TITLE}
      entries={entries}
      first={port.opensAt}
      lands={port.lands}
      asked={port.asked}
      at={at}
      onShown={port.onShown}
      seats={port.keepers}
      onYou={onYou}
    >
      {only("every")}
    </SectionedPage>
  );
}

function PageOf({
  entriesWith,
  listsToolkits,
  only,
  onYou,
}: {
  readonly entriesWith: EntriesWith;
  readonly listsToolkits: boolean;
  readonly only: Only;
  readonly onYou: ReactNode;
}) {
  const port = useSettingsPort();
  const reach = useReach().settings;
  if (port.kind === "none") return <Elsewhere />;
  const known = entriesWith([], port.updates !== null);
  if (reach.kind === "own") {
    const reached = known.filter((entry) => isPhoneJob(entry.job));
    return (
      <PhoneSettings
        phone={reach.phone}
        port={port}
        entries={reached}
        onYou={onYou}
      >
        {only(reached.map((entry) => entry.key))}
      </PhoneSettings>
    );
  }
  if (!listsToolkits && known.length < 2)
    return <OneColumn>{only("every")}</OneColumn>;
  return (
    <FromLive>
      {(at) => (
        <ListedPage
          at={at}
          port={port}
          entriesWith={entriesWith}
          only={only}
          onYou={onYou}
        />
      )}
    </FromLive>
  );
}

type KeptOf = Given<typeof SettingsPage.props>["kept"];

const jobEntry = (
  job: JobId,
  known: readonly ListedJob[],
): readonly JobEntry[] => {
  const words = jobNameOf(job, known);
  return words === null ? [] : [{ key: job, words, icon: jobIconOf(job), job }];
};

const entriesOf = (
  child: unknown,
  kept: KeptOf,
  listed: readonly ListedJob[],
  updates: boolean,
): readonly JobEntry[] => [
  ...kept([child], JobSection).flatMap((one) => {
    const parsed = JobId.parse(one.props.job);
    return parsed.kind === "id" ? jobEntry(parsed.id, listed) : [];
  }),
  ...(kept([child], ToolkitJobs).length === 0
    ? []
    : listed
        .filter((job) => tendJobOf(job.id) === null)
        .flatMap((job) => jobEntry(job.id, listed))),
  ...OLD_SECTIONS.filter(
    (one) =>
      kept([child], one.part).length > 0 &&
      (one.part !== UpdatesSection || updates),
  ).map((one) => ({ ...one.entry, job: tendJobId(one.job) })),
];

const entriesIn =
  (children: readonly unknown[], kept: KeptOf): EntriesWith =>
  (listed, updates) => {
    const every = children.flatMap((child) =>
      entriesOf(child, kept, listed, updates),
    );
    return every.filter(
      (entry, at) => every.findIndex((one) => one.key === entry.key) === at,
    );
  };

export const DrawnSettingsPage = drawn(
  SettingsPage,
  ({ props, held, kept }) => (
    <PageOf
      entriesWith={entriesIn(props.children, kept)}
      listsToolkits={kept(props.children, ToolkitJobs).length > 0}
      onYou={held(WAITING_ON_YOU)}
      only={(keys) =>
        held(
          keys === "every"
            ? props.children
            : props.children.filter((child) =>
                entriesOf(child, kept, [], true).some((entry) =>
                  keys.includes(entry.key),
                ),
              ),
        )
      }
    />
  ),
);
