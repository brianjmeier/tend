import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Subject, TendyId } from "../../../../packages/protocol/src/index";
import type { IconName } from "../kit/icons";
import type { Layout } from "../screen/screen";
import {
  archivedEverywhere,
  closedEverywhere,
  focusedLeaf,
  HOME,
  openedNext,
  pruned,
  steppedTo,
  tabsOf,
  workspaceOf,
  workspaceRead,
  type Workspace,
} from "./layout";
import { startedIn } from "./shown";
import {
  tabOffered,
  type Offered,
} from "../../../../packages/view/src/offered";
import { readText, writeKept } from "../composer/stash";

export { tabKey } from "./layout";

export type OpenTab = Exclude<Subject, { readonly kind: "home" }>;

export const HOME_NAME = "Home";

export type Place = {
  readonly read: () => string | null;
  readonly write: (text: string) => void;
};

export type BoardWindows = {
  readonly open: (tab: Subject, title: string) => Promise<string | null>;
};

export type Opening = {
  readonly start: Workspace;
  readonly place: Place;
  readonly windows: BoardWindows;
  readonly reload: () => void;
};

export const NOWHERE: Place = { read: () => null, write: () => {} };

export const NO_WINDOWS: BoardWindows = {
  open: async () => "This page cannot open a window of its own.",
};

export const openingOf = (
  open: readonly OpenTab[],
  active: Subject,
): Opening => ({
  start: workspaceOf([HOME, ...open], active),
  place: NOWHERE,
  windows: NO_WINDOWS,
  reload: () => {},
});

export type Tabs = {
  readonly workspace: Workspace;
  readonly active: Subject;
  readonly seen: ReadonlyMap<TendyId, string>;
  readonly labelOf: (tab: Subject) => string;
};

export type HeldTabs = {
  readonly tabs: Tabs;
  readonly change: (edit: (workspace: Workspace) => Workspace) => void;
  readonly open: (tab: Subject) => void;
  readonly openNew: (tab: Subject) => void;
  readonly openStarted: (tendy: TendyId, name: string) => void;
  readonly openNamed: (tendy: TendyId, name: string) => void;
  readonly close: (tab: Subject) => void;
  readonly archived: (tendy: TendyId, parent: TendyId | null) => void;
  readonly archives: number;
  readonly left: TendyId | null;
};

const NONE_SEEN: ReadonlyMap<TendyId, string> = new Map();

export const TAB_LABEL = {
  home: HOME_NAME,
  settings: "Settings",
  archive: "Archive",
  health: "Health",
  kit: "The kit",
} as const;

export const TAB_ICON: Readonly<Record<Subject["kind"], IconName>> = {
  home: "home",
  tendy: "users",
  settings: "settings",
  archive: "archive",
  health: "health",
  kit: "shapes",
  terminal: "terminal",
};

const UNNAMED = "A Tendy";

type Kept = {
  readonly workspace: Workspace;
  readonly read: boolean;
  readonly left: TendyId | null;
};

const leftIn = (workspace: Workspace): TendyId | null => {
  const active = focusedLeaf(workspace).active;
  return active.kind === "tendy" ? active.tendy : null;
};

const keptOf = (opening: Opening, offered: Offered): Kept => {
  const text = readText(opening.place);
  const whole = text === null ? null : workspaceRead(text);
  const read =
    whole === null ? null : pruned(whole, (tab) => tabOffered(tab, offered));
  const workspace = read ?? opening.start;
  return { workspace, read: read !== null, left: leftIn(workspace) };
};

export const useTabs = (
  opening: Opening,
  nameOf: (tendy: TendyId) => string | null,
  home: TendyId | null,
  known: boolean,
  layout: Layout | null,
  offered: Offered,
): HeldTabs => {
  const [kept] = useState(() => keptOf(opening, offered));
  const [workspace, setWorkspace] = useState<Workspace>(() =>
    layout === null ? kept.workspace : startedIn(kept.workspace, layout),
  );
  const [started, setStarted] = useState(layout !== null);
  if (!started && layout !== null) {
    setStarted(true);
    setWorkspace(startedIn(workspace, layout));
  }
  const [seen, setSeen] = useState(NONE_SEEN);
  const [given, setGiven] = useState(NONE_SEEN);
  const [archives, setArchives] = useState(0);
  const prune = useRef(kept.read);
  const [place] = useState(() => opening.place);
  useEffect(() => {
    if (!known || !prune.current) return;
    prune.current = false;
    setWorkspace((held) =>
      pruned(
        held,
        (tab) =>
          (tab.kind !== "tendy" && tab.kind !== "terminal") ||
          nameOf(tab.tendy) !== null,
      ),
    );
  }, [known, nameOf]);
  useEffect(() => writeKept(place, workspace), [place, workspace]);
  useEffect(() => {
    const fresh = tabsOf(workspace).flatMap((tab) => {
      if (tab.kind !== "tendy" && tab.kind !== "terminal") return [];
      const name = nameOf(tab.tendy);
      return name === null || seen.get(tab.tendy) === name
        ? []
        : [[tab.tendy, name] as const];
    });
    if (fresh.length > 0) setSeen((held) => new Map([...held, ...fresh]));
  }, [workspace, nameOf, seen]);
  const labelOf = useCallback(
    (tab: Subject): string => {
      const nameFor = (tendy: TendyId): string =>
        nameOf(tendy) ?? seen.get(tendy) ?? given.get(tendy) ?? UNNAMED;
      if (tab.kind === "tendy") return nameFor(tab.tendy);
      if (tab.kind === "terminal")
        return `Terminal · ${tab.tendy === home ? HOME_NAME : nameFor(tab.tendy)}`;
      return TAB_LABEL[tab.kind];
    },
    [nameOf, seen, given, home],
  );
  const change = useCallback(
    (edit: (workspace: Workspace) => Workspace): void => setWorkspace(edit),
    [],
  );
  const open = useCallback(
    (tab: Subject): void => setWorkspace((held) => steppedTo(held, tab)),
    [],
  );
  const openNew = useCallback(
    (tab: Subject): void =>
      layout === "panes"
        ? setWorkspace((held) => openedNext(held, tab))
        : setWorkspace((held) => steppedTo(held, tab)),
    [layout],
  );
  const openStarted = useCallback(
    (tendy: TendyId, name: string): void => {
      setGiven((held) => new Map(held).set(tendy, name));
      openNew({ kind: "tendy", tendy });
    },
    [openNew],
  );
  const openNamed = useCallback(
    (tendy: TendyId, name: string): void => {
      setGiven((held) => new Map(held).set(tendy, name));
      open({ kind: "tendy", tendy });
    },
    [open],
  );
  const close = useCallback(
    (tab: Subject): void => setWorkspace((held) => closedEverywhere(held, tab)),
    [],
  );
  const archived = useCallback(
    (tendy: TendyId, parent: TendyId | null): void => {
      setWorkspace((held) =>
        archivedEverywhere(
          held,
          tendy,
          parent === null || parent === home
            ? HOME
            : { kind: "tendy", tendy: parent },
        ),
      );
      setArchives((times) => times + 1);
    },
    [home],
  );
  return useMemo(
    () => ({
      tabs: { workspace, active: focusedLeaf(workspace).active, seen, labelOf },
      change,
      open,
      openNew,
      openStarted,
      openNamed,
      close,
      archived,
      archives,
      left: kept.left,
    }),
    [
      workspace,
      seen,
      labelOf,
      change,
      open,
      openNew,
      openStarted,
      openNamed,
      close,
      archived,
      archives,
      kept.left,
    ],
  );
};
