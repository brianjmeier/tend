import {
  isRecord,
  TendyId,
  type Subject,
} from "../../../../packages/protocol/src/index";
import {
  EMPTY_TRAIL,
  parseTrail,
  stepped,
  TRAIL_CAP,
  visited,
  without,
  type Step,
  type Trail,
} from "./history";

export type PaneId = number;

export type Leaf = {
  readonly kind: "leaf";
  readonly id: PaneId;
  readonly tabs: readonly Subject[];
  readonly active: Subject;
  readonly trail: Trail<Subject>;
};

export type Direction = "row" | "column";

export type Part = { readonly node: Panes; readonly ratio: number };

export type Split = {
  readonly kind: "split";
  readonly direction: Direction;
  readonly children: readonly Part[];
};

export type Panes = Leaf | Split;

export type Workspace = {
  readonly panes: Panes;
  readonly focus: PaneId;
  readonly minted: PaneId;
};

export type Edge = "left" | "right" | "top" | "bottom";

export type Room = { readonly width: number; readonly height: number };

export type Path = readonly number[];

export const PANE_MIN_WIDTH = 480;

export const PANE_MIN_HEIGHT = 360;

export const HOME: Subject = { kind: "home" };

export const tabKey = (tab: Subject): string => {
  if (tab.kind === "tendy" || tab.kind === "terminal")
    return `${tab.kind}:${tab.tendy}`;
  return tab.kind;
};

export const sameTab = (a: Subject, b: Subject): boolean =>
  tabKey(a) === tabKey(b);

const holds = (leaf: Leaf, tab: Subject): boolean =>
  leaf.tabs.some((each) => sameTab(each, tab));

const visit = (leaf: Leaf, tab: Subject): Leaf => ({
  ...leaf,
  active: tab,
  trail: visited(leaf.trail, tab, sameTab),
});

const homeOnly = (leaf: Leaf): Leaf => visit({ ...leaf, tabs: [HOME] }, HOME);

const leafOf = (
  id: PaneId,
  tabs: readonly Subject[],
  active: Subject,
): Leaf => ({
  kind: "leaf",
  id,
  tabs,
  active,
  trail: visited(EMPTY_TRAIL, active, sameTab),
});

export const workspaceOf = (
  tabs: readonly Subject[],
  active: Subject,
): Workspace => {
  const held = tabs.some((tab) => sameTab(tab, active))
    ? tabs
    : [...tabs, active];
  return { panes: leafOf(1, held, active), focus: 1, minted: 1 };
};

export const leaves = (panes: Panes): readonly Leaf[] =>
  panes.kind === "leaf"
    ? [panes]
    : panes.children.flatMap((child) => leaves(child.node));

export const tabsOf = (workspace: Workspace): readonly Subject[] =>
  leaves(workspace.panes).flatMap((leaf) => leaf.tabs);

export const leafIn = (workspace: Workspace, id: PaneId): Leaf | null =>
  leaves(workspace.panes).find((leaf) => leaf.id === id) ?? null;

export const focusedLeaf = (workspace: Workspace): Leaf =>
  leafIn(workspace, workspace.focus) ?? leaves(workspace.panes)[0]!;

export const closable = (workspace: Workspace, tab: Subject): boolean =>
  tab.kind !== "home" || tabsOf(workspace).length > 1;

type Edit = (leaf: Leaf) => Panes | null;

const rebuilt = (panes: Panes, edit: Edit): Panes | null => {
  if (panes.kind === "leaf") return edit(panes);
  const children = panes.children.flatMap((child) => {
    const node = rebuilt(child.node, edit);
    return node === null ? [] : [{ node, ratio: child.ratio }];
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0]!.node;
  return { ...panes, children };
};

const settled = (
  workspace: Workspace,
  panes: Panes | null,
  focus: PaneId,
): Workspace => {
  if (panes === null) return workspace;
  const all = leaves(panes);
  if (all.some((leaf) => leaf.id === focus))
    return { ...workspace, panes, focus };
  const was = Math.max(
    0,
    leaves(workspace.panes).findIndex((leaf) => leaf.id === focus),
  );
  return { ...workspace, panes, focus: all[Math.min(was, all.length - 1)]!.id };
};

const editing = (workspace: Workspace, edit: Edit, focus: PaneId): Workspace =>
  settled(workspace, rebuilt(workspace.panes, edit), focus);

const ARCHIVE: Subject = { kind: "archive" };

const shownAfterClosing = (leaf: Leaf, tabs: readonly Subject[]): Subject => {
  const cameFrom = leaf.trail.entries[leaf.trail.at - 1];
  if (
    cameFrom !== undefined &&
    sameTab(cameFrom, ARCHIVE) &&
    tabs.some((each) => sameTab(each, ARCHIVE))
  )
    return cameFrom;
  return tabs[0]!;
};

const withoutTab = (leaf: Leaf, tab: Subject): Leaf | null => {
  if (!holds(leaf, tab)) return leaf;
  const tabs = leaf.tabs.filter((each) => !sameTab(each, tab));
  if (tabs.length === 0) return null;
  return {
    ...leaf,
    tabs,
    active: sameTab(leaf.active, tab)
      ? shownAfterClosing(leaf, tabs)
      : leaf.active,
  };
};

const placed = (leaf: Leaf, tab: Subject, before: Subject | null): Leaf => {
  const kept = leaf.tabs.filter((each) => !sameTab(each, tab));
  const at =
    before === null ? -1 : kept.findIndex((each) => sameTab(each, before));
  const tabs =
    at === -1 ? [...kept, tab] : [...kept.slice(0, at), tab, ...kept.slice(at)];
  return visit({ ...leaf, tabs }, tab);
};

export const activated = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
): Workspace =>
  editing(
    workspace,
    (leaf) => (leaf.id === id && holds(leaf, tab) ? visit(leaf, tab) : leaf),
    id,
  );

export const opened = (workspace: Workspace, tab: Subject): Workspace => {
  const here = focusedLeaf(workspace);
  if (holds(here, tab)) return activated(workspace, here.id, tab);
  const elsewhere = leaves(workspace.panes).find((leaf) => holds(leaf, tab));
  if (elsewhere !== undefined) return activated(workspace, elsewhere.id, tab);
  return openedIn(workspace, here.id, tab, null);
};

export const openedNext = (workspace: Workspace, tab: Subject): Workspace => {
  const here = focusedLeaf(workspace);
  if (leaves(workspace.panes).some((leaf) => holds(leaf, tab)))
    return opened(workspace, tab);
  const after =
    here.tabs[here.tabs.findIndex((each) => sameTab(each, here.active)) + 1] ??
    null;
  return openedIn(workspace, here.id, tab, after);
};

const isGarden = (tab: Subject): boolean =>
  tab.kind === "home" || tab.kind === "tendy";

export const steppedTo = (workspace: Workspace, tab: Subject): Workspace => {
  const here = focusedLeaf(workspace);
  const elsewhere = leaves(workspace.panes).some((leaf) => holds(leaf, tab));
  if (elsewhere || !isGarden(tab) || !isGarden(here.active))
    return opened(workspace, tab);
  return editing(
    workspace,
    (leaf) =>
      leaf.id === here.id
        ? visit(
            {
              ...leaf,
              tabs: leaf.tabs.map((each) =>
                sameTab(each, leaf.active) ? tab : each,
              ),
            },
            tab,
          )
        : leaf,
    here.id,
  );
};

export const openedIn = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
  before: Subject | null,
): Workspace =>
  editing(
    workspace,
    (leaf) => (leaf.id === id ? placed(leaf, tab, before) : leaf),
    id,
  );

const lastLeft = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
): Workspace | null => {
  const leaf = leafIn(workspace, id);
  if (
    leaf === null ||
    leaves(workspace.panes).length > 1 ||
    leaf.tabs.length !== 1 ||
    !holds(leaf, tab)
  )
    return null;
  return editing(
    workspace,
    (each) => (each.id === id ? homeOnly(each) : each),
    id,
  );
};

export const closedIn = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
): Workspace => {
  if (!closable(workspace, tab)) return workspace;
  return (
    lastLeft(workspace, id, tab) ??
    editing(
      workspace,
      (leaf) => (leaf.id === id ? withoutTab(leaf, tab) : leaf),
      workspace.focus,
    )
  );
};

export const closedEverywhere = (
  workspace: Workspace,
  tab: Subject,
): Workspace => {
  if (!closable(workspace, tab)) return workspace;
  if (tabsOf(workspace).every((each) => sameTab(each, tab)))
    return editing(
      workspace,
      (leaf) => (leaf.id === workspace.focus ? homeOnly(leaf) : null),
      workspace.focus,
    );
  return editing(workspace, (leaf) => withoutTab(leaf, tab), workspace.focus);
};

const afterArchiveIn = (
  leaf: Leaf,
  archived: Subject,
  terminal: Subject,
  above: Subject,
): Leaf => {
  const gone = (tab: Subject): boolean =>
    sameTab(tab, archived) || sameTab(tab, terminal);
  const trail = without(leaf.trail, gone, sameTab);
  if (!gone(leaf.active))
    return { ...leaf, tabs: leaf.tabs.filter((each) => !gone(each)), trail };
  const placedAbove = holds(leaf, above)
    ? leaf.tabs
    : leaf.tabs.map((each) => (sameTab(each, leaf.active) ? above : each));
  return visit(
    { ...leaf, tabs: placedAbove.filter((each) => !gone(each)), trail },
    above,
  );
};

export const archivedEverywhere = (
  workspace: Workspace,
  tendy: TendyId,
  above: Subject,
): Workspace =>
  editing(
    workspace,
    (leaf) =>
      afterArchiveIn(
        leaf,
        { kind: "tendy", tendy },
        { kind: "terminal", tendy },
        above,
      ),
    workspace.focus,
  );

const keptIn = (
  workspace: Workspace,
  id: PaneId,
  keep: (leaf: Leaf) => Leaf,
): Workspace => {
  const leaf = leafIn(workspace, id);
  if (leaf === null) return workspace;
  const next = keep(leaf);
  if (next.tabs.length === leaf.tabs.length) return workspace;
  return editing(workspace, (each) => (each.id === id ? next : each), id);
};

const shownOr = (leaf: Leaf, tabs: readonly Subject[], tab: Subject): Leaf => {
  const kept = { ...leaf, tabs };
  return holds(kept, leaf.active) ? kept : visit(kept, tab);
};

export const othersClosed = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
): Workspace =>
  keptIn(workspace, id, (leaf) =>
    holds(leaf, tab)
      ? shownOr(
          leaf,
          leaf.tabs.filter((each) => sameTab(each, tab)),
          tab,
        )
      : leaf,
  );

export const rightClosed = (
  workspace: Workspace,
  id: PaneId,
  tab: Subject,
): Workspace =>
  keptIn(workspace, id, (leaf) => {
    const at = leaf.tabs.findIndex((each) => sameTab(each, tab));
    return at === -1
      ? leaf
      : shownOr(
          leaf,
          leaf.tabs.filter((_, index) => index <= at),
          tab,
        );
  });

export const allClosed = (workspace: Workspace, id: PaneId): Workspace => {
  if (leaves(workspace.panes).length > 1) return paneClosed(workspace, id);
  const leaf = leafIn(workspace, id);
  if (leaf === null || (leaf.tabs.length === 1 && holds(leaf, HOME)))
    return workspace;
  return editing(
    workspace,
    (each) => (each.id === id ? homeOnly(each) : each),
    id,
  );
};

export const paneClosed = (workspace: Workspace, id: PaneId): Workspace => {
  const all = leaves(workspace.panes);
  if (all.length < 2) return workspace;
  const at = all.findIndex((leaf) => leaf.id === id);
  const next = all[at === 0 ? 1 : at - 1]!;
  return editing(workspace, (leaf) => (leaf.id === id ? null : leaf), next.id);
};

export const focusedAt = (workspace: Workspace, index: number): Workspace => {
  const leaf = leaves(workspace.panes)[index];
  return leaf === undefined ? workspace : { ...workspace, focus: leaf.id };
};

export const focusedOn = (workspace: Workspace, id: PaneId): Workspace =>
  leafIn(workspace, id) === null ? workspace : { ...workspace, focus: id };

export const tabStepped = (workspace: Workspace, delta: 1 | -1): Workspace => {
  const leaf = focusedLeaf(workspace);
  const at = Math.max(
    0,
    leaf.tabs.findIndex((tab) => sameTab(tab, leaf.active)),
  );
  const next = leaf.tabs[(at + delta + leaf.tabs.length) % leaf.tabs.length]!;
  return activated(workspace, leaf.id, next);
};

const walkedTabs = (leaf: Leaf, entry: Subject): readonly Subject[] => {
  if (holds(leaf, entry)) return leaf.tabs;
  if (isGarden(entry) && isGarden(leaf.active))
    return leaf.tabs.map((each) => (sameTab(each, leaf.active) ? entry : each));
  return [...leaf.tabs, entry];
};

export type BehindTheStart = "Home" | "nothing";

export const steppedFrom = (
  leaf: Leaf,
  delta: -1 | 1,
  live: (tab: Subject) => boolean,
  behind: BehindTheStart,
): Step<Subject> | null => {
  const step = stepped(
    leaf.trail,
    delta,
    (tab) => live(tab) && !sameTab(tab, leaf.active),
  );
  if (
    step !== null ||
    delta === 1 ||
    behind === "nothing" ||
    sameTab(leaf.active, HOME)
  )
    return step;
  return {
    trail: {
      entries: [
        HOME,
        ...leaf.trail.entries.slice(Math.max(0, leaf.trail.at)),
      ].slice(0, TRAIL_CAP),
      at: 0,
    },
    entry: HOME,
  };
};

export const walked = (
  workspace: Workspace,
  delta: -1 | 1,
  live: (tab: Subject) => boolean,
  behind: BehindTheStart,
): Workspace => {
  const leaf = focusedLeaf(workspace);
  const step = steppedFrom(leaf, delta, live, behind);
  if (step === null) return workspace;
  return editing(
    workspace,
    (each) => {
      if (each.id !== leaf.id) return each;
      return {
        ...each,
        tabs: walkedTabs(each, step.entry),
        active: step.entry,
        trail: step.trail,
      };
    },
    leaf.id,
  );
};

const directionOf = (edge: Edge): Direction =>
  edge === "left" || edge === "right" ? "row" : "column";

export const roomFor = (edge: Edge, room: Room): boolean => {
  if (room.width === 0 || room.height === 0) return true;
  return directionOf(edge) === "row"
    ? room.width >= PANE_MIN_WIDTH * 2
    : room.height >= PANE_MIN_HEIGHT * 2;
};

export type Moving = { readonly tab: Subject; readonly from: PaneId | null };

export type Splitting =
  | { readonly kind: "split"; readonly workspace: Workspace }
  | { readonly kind: "narrow" };

export const splitWith = (
  workspace: Workspace,
  id: PaneId,
  edge: Edge,
  moving: Moving,
  room: Room,
): Splitting => {
  if (!roomFor(edge, room)) return { kind: "narrow" };
  const target = leafIn(workspace, id);
  if (target === null) return { kind: "narrow" };
  const minted = workspace.minted + 1;
  const arrival = leafOf(minted, [moving.tab], moving.tab);
  const first = edge === "left" || edge === "top";
  const split = (leaf: Leaf): Panes => {
    const children = first ? [arrival, leaf] : [leaf, arrival];
    return {
      kind: "split",
      direction: directionOf(edge),
      children: children.map((node) => ({ node, ratio: 1 })),
    };
  };
  const moved = (leaf: Leaf): Leaf | null =>
    moving.from === leaf.id && leaf.id !== id
      ? withoutTab(leaf, moving.tab)
      : leaf;
  const stripped = moving.from === id ? withoutTab(target, moving.tab) : target;
  if (stripped === null) return { kind: "narrow" };
  const panes = rebuilt(workspace.panes, (leaf) =>
    leaf.id === id ? split(stripped) : moved(leaf),
  );
  return {
    kind: "split",
    workspace: settled({ ...workspace, minted }, panes, minted),
  };
};

export const split = (
  workspace: Workspace,
  edge: Edge,
  room: Room,
): Splitting => {
  const leaf = focusedLeaf(workspace);
  return splitWith(
    workspace,
    leaf.id,
    edge,
    { tab: leaf.active, from: null },
    room,
  );
};

export type Beside = {
  readonly kind: "beside" | "narrow";
  readonly workspace: Workspace;
};

export const besideFocused = (
  workspace: Workspace,
  tab: Subject,
  room: Room,
): Beside => {
  const here = focusedLeaf(workspace);
  const moving = {
    tab,
    from: holds(here, tab) && !sameTab(here.active, tab) ? here.id : null,
  };
  const splitting = splitWith(workspace, here.id, "right", moving, room);
  if (splitting.kind === "split")
    return { kind: "beside", workspace: splitting.workspace };
  const all = leaves(workspace.panes);
  const neighbour =
    all[(all.findIndex((leaf) => leaf.id === here.id) + 1) % all.length]!;
  return {
    kind: neighbour.id === here.id ? "narrow" : "beside",
    workspace: openedIn(workspace, neighbour.id, tab, null),
  };
};

export const movedInto = (
  workspace: Workspace,
  moving: Moving,
  id: PaneId,
  before: Subject | null,
): Workspace => {
  if (moving.from === id || moving.from === null)
    return openedIn(workspace, id, moving.tab, before);
  const from = moving.from;
  return editing(
    workspace,
    (leaf) => {
      if (leaf.id === id) return placed(leaf, moving.tab, before);
      if (leaf.id === from) return withoutTab(leaf, moving.tab);
      return leaf;
    },
    id,
  );
};

const splitAt = (panes: Panes, path: Path): Split | null => {
  const node = path.reduce<Panes | null>(
    (at, index) =>
      at?.kind === "split" ? (at.children[index]?.node ?? null) : null,
    panes,
  );
  return node?.kind === "split" ? node : null;
};

const replacedAt = (
  panes: Panes,
  path: Path,
  replace: (split: Split) => Split,
): Panes => {
  if (panes.kind === "leaf") return panes;
  if (path.length === 0) return replace(panes);
  const [index, ...rest] = path;
  return {
    ...panes,
    children: panes.children.map((child, at) =>
      at === index
        ? { ...child, node: replacedAt(child.node, rest, replace) }
        : child,
    ),
  };
};

export const adjusted = (
  workspace: Workspace,
  path: Path,
  index: number,
  delta: number,
  least: number,
): Workspace => {
  const split = splitAt(workspace.panes, path);
  const before = split?.children[index];
  const after = split?.children[index + 1];
  if (before === undefined || after === undefined) return workspace;
  const moved = Math.min(
    Math.max(delta, least - before.ratio),
    after.ratio - least,
  );
  if (moved === 0) return workspace;
  const ratioOf = (at: number, ratio: number): number => {
    if (at === index) return before.ratio + moved;
    if (at === index + 1) return after.ratio - moved;
    return ratio;
  };
  return {
    ...workspace,
    panes: replacedAt(workspace.panes, path, (node) => ({
      ...node,
      children: node.children.map((child, at) => ({
        ...child,
        ratio: ratioOf(at, child.ratio),
      })),
    })),
  };
};

export const evened = (workspace: Workspace, path: Path): Workspace =>
  splitAt(workspace.panes, path) === null
    ? workspace
    : {
        ...workspace,
        panes: replacedAt(workspace.panes, path, (node) => ({
          ...node,
          children: node.children.map((child) => ({ ...child, ratio: 1 })),
        })),
      };

export const pruned = (
  workspace: Workspace,
  live: (tab: Subject) => boolean,
): Workspace => {
  const panes = rebuilt(workspace.panes, (leaf) => {
    const tabs = leaf.tabs.filter(live);
    if (tabs.length === 0) return null;
    return {
      ...leaf,
      tabs,
      active: tabs.find((tab) => sameTab(tab, leaf.active)) ?? tabs[0]!,
    };
  });
  if (panes === null) return workspaceOf([HOME], HOME);
  return settled(workspace, panes, workspace.focus);
};

const subjectOf = (value: unknown): Subject | null => {
  if (!isRecord(value)) return null;
  const { kind, tendy } = value;
  if (
    kind === "home" ||
    kind === "settings" ||
    kind === "archive" ||
    kind === "health" ||
    kind === "kit"
  )
    return { kind };
  if ((kind !== "tendy" && kind !== "terminal") || typeof tendy !== "string")
    return null;
  const parsed = TendyId.parse(tendy);
  return parsed.kind === "id" ? { kind, tendy: parsed.id } : null;
};

const isPaneId = (value: unknown): value is PaneId =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

const leafRead = (value: Record<string, unknown>): Leaf | null => {
  const { id, tabs, active, trail } = value;
  if (!isPaneId(id) || !Array.isArray(tabs) || tabs.length === 0) return null;
  const read = tabs.map(subjectOf);
  if (!read.every((tab): tab is Subject => tab !== null)) return null;
  const shown = subjectOf(active);
  const kept = parseTrail(trail, subjectOf);
  if (
    shown === null ||
    kept === null ||
    !read.some((tab) => sameTab(tab, shown))
  )
    return null;
  return { kind: "leaf", id, tabs: read, active: shown, trail: kept };
};

const panesRead = (value: unknown): Panes | null => {
  if (!isRecord(value)) return null;
  if (value.kind === "leaf") return leafRead(value);
  const { direction, children } = value;
  if (
    value.kind !== "split" ||
    (direction !== "row" && direction !== "column") ||
    !Array.isArray(children) ||
    children.length < 2
  )
    return null;
  const parts = children.map((child): Part | null => {
    if (!isRecord(child)) return null;
    const { node, ratio } = child;
    const read = panesRead(node);
    return read === null ||
      typeof ratio !== "number" ||
      !Number.isFinite(ratio) ||
      ratio <= 0
      ? null
      : { node: read, ratio };
  });
  return parts.every((part): part is Part => part !== null)
    ? { kind: "split", direction, children: parts }
    : null;
};

export const workspaceRead = (text: string): Workspace | null => {
  const value = (() => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  if (!isRecord(value)) return null;
  const { panes, focus, minted } = value;
  const read = panesRead(panes);
  if (read === null || !isPaneId(focus) || !isPaneId(minted)) return null;
  const ids = leaves(read).map((leaf) => leaf.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => id > minted))
    return null;
  return settled({ panes: read, focus, minted }, read, focus);
};

export const workspaceText = (workspace: Workspace): string =>
  JSON.stringify(workspace);
