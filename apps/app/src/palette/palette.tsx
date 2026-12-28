import { isPhoneJob } from "../../../../packages/protocol/src/phone";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  useId,
} from "react";
import { createPortal } from "react-dom";

import { ModalLayer } from "../kit/modal-layer";
import type {
  Client,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import type {
  ListedSetting,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { HOME_NAME } from "../../../../packages/view/src/index";
import {
  machineHeadingOf,
  THIS_MACHINE_WORDS,
} from "../../../../packages/view/src/machines";
import type { Offered } from "../../../../packages/view/src/offered";
import {
  EVERY_SETTING,
  withDeviceSettings,
  type DeviceSettings,
  type PaletteRow,
  type PaletteSection,
  type PaletteSetting,
  type PaletteView,
} from "../../../../packages/view/src/palette";
import {
  labelParts,
  searchScorer,
  type LabelPart,
} from "../../../../packages/view/src/search-match";
import { useOnPhone } from "../screen/on-screen";
import type { Layout } from "../screen/screen";
import type { IconName } from "../kit/icons";
import { canAssist, ReachContext } from "../kit/offered";
import {
  activeIn,
  LabelText,
  Palette,
  PaletteField,
  PaletteList,
  type PaletteSection as DrawnSection,
} from "../kit/palette";
import { GlyphPress } from "../kit/glyph-press";
import { facedKey, facedParts } from "../shell/key-face";
import { Kbd } from "../kit/primitives";
import { usePointerMoves } from "../kit/use-pointer-moves";
import { outcomeOf } from "../outcome";
import { drawnOnThePage } from "../settings/on-the-page";
import {
  printedFor,
  shortcutOf,
  SHORTCUTS,
  type Platform,
  type ShellCommand,
} from "../shell/keys";

export type CommandRow = {
  readonly id: string;
  readonly label: string;
  readonly parts: readonly LabelPart[];
  readonly keys: string;
  readonly command: ShellCommand;
};

export type Opens = "here" | "beside";

export const SHELL_SECTION = "Shell";

const OFFERED: ReadonlySet<ShellCommand["kind"]> = new Set([
  "split",
  "new-tab",
  "close-tab",
  "tab",
  "history",
  "settings",
  "reload",
  "composer",
  "talk",
  "start",
  "kit",
  "sidebar",
  "next",
  "out",
  "rename",
]);

const PANE_ONLY: ReadonlySet<ShellCommand["kind"]> = new Set([
  "split",
  "new-tab",
  "close-tab",
  "tab",
]);

const WITHOUT_KEYS: ReadonlySet<ShellCommand["kind"]> = new Set([
  "settings",
  "kit",
  "reload",
]);

const ACTIONS_ONLY = ">";

export type ShellRowScope = {
  readonly keys: "pressed" | "none";
  readonly layout: Layout;
  readonly offered: Offered;
  readonly draftingGarden: boolean;
};

const allowedCommand = (
  command: ShellCommand,
  scope: ShellRowScope,
): boolean => {
  if (!OFFERED.has(command.kind)) return false;
  if (scope.keys === "none" && !WITHOUT_KEYS.has(command.kind)) return false;
  if (
    scope.draftingGarden &&
    !["split", "sidebar", "settings", "start", "close-tab", "out"].includes(
      command.kind,
    )
  )
    return false;
  if (command.kind === "composer" && command.command.kind === "mark")
    return false;
  if (scope.layout !== "panes" && PANE_ONLY.has(command.kind)) return false;
  if (command.kind === "start" && !scope.offered.startTendies) return false;
  if (command.kind === "rename" && !scope.offered.tendTendies) return false;
  return true;
};

export const shellRows = (
  query: string,
  scope: ShellRowScope,
): readonly CommandRow[] => {
  const trimmed = query.trim();
  const words = trimmed.startsWith(ACTIONS_ONLY)
    ? trimmed.slice(ACTIONS_ONLY.length).trim()
    : trimmed;
  if (trimmed.length === 0) return [];
  const score = searchScorer(words);
  return SHORTCUTS.flatMap((shortcut, index) => {
    const command = shortcut.command(shortcut.keys.keys[0]!);
    if (
      !allowedCommand(command, scope) ||
      SHORTCUTS.findIndex((one) => one.words === shortcut.words) !== index
    )
      return [];
    const match = score(shortcut.words, shortcut.group, []);
    if (match === null) return [];
    const parts =
      match.ranges.length === 0
        ? [{ text: shortcut.words, matched: false }]
        : labelParts(shortcut.words, match.ranges);
    return [
      {
        id: `shell-${index}`,
        label: shortcut.words,
        parts,
        keys: shortcut.keys.printed,
        command,
      },
    ];
  });
};

const COMMAND_ICON: Readonly<Partial<Record<ShellCommand["kind"], IconName>>> =
  {
    sidebar: "tree",
    settings: "settings",
    reload: "retry",
    "new-tab": "home",
    "close-tab": "x",
    rename: "pencil",
  };

const commandIcon = (command: ShellCommand): IconName => {
  if (command.kind === "split")
    return command.edge === "right" ? "split_right" : "split_down";
  return COMMAND_ICON[command.kind] ?? "chevron_r";
};

const opensBeside = (
  platform: Platform,
  event: KeyboardEvent<HTMLInputElement>,
): boolean => {
  const shortcut = shortcutOf(platform, {
    key: event.key,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    repeat: false,
  });
  return (
    shortcut !== null &&
    shortcut.command(event.key.toLowerCase()).kind === "beside"
  );
};

const inHeldOrder = <Item,>(
  held: readonly string[],
  items: readonly Item[],
  key: (item: Item) => string,
): Item[] => {
  const byKey = new Map(items.map((item) => [key(item), item]));
  const kept = held.flatMap((at) => {
    const item = byKey.get(at);
    return item === undefined ? [] : [item];
  });
  const known = new Set(held);
  return [...kept, ...items.filter((item) => !known.has(key(item)))];
};

type HeldOrder = {
  readonly query: string;
  readonly labels: readonly string[];
  readonly rows: ReadonlyMap<string, readonly string[]>;
};

const useOrderWhileOpen = (
  sections: readonly PaletteSection[],
  query: string,
): readonly PaletteSection[] => {
  const held = useRef<HeldOrder | null>(null);
  const last = held.current;
  const ordered =
    last === null || last.query !== query
      ? sections
      : inHeldOrder(last.labels, sections, (section) => section.label).map(
          (section) => ({
            label: section.label,
            rows: inHeldOrder(
              last.rows.get(section.label) ?? [],
              section.rows,
              (row) => row.id,
            ),
          }),
        );
  held.current = {
    query,
    labels: ordered.map((section) => section.label),
    rows: new Map(
      ordered.map((section) => [
        section.label,
        section.rows.map((row) => row.id),
      ]),
    ),
  };
  return ordered;
};

const optionId = (id: string): string => `palette-${id}`;

const NO_SETTINGS: readonly PaletteSetting[] = [];

const ON_THIS_MACHINE = { kind: "machine" } as const;

const keptIn = (
  called: readonly ListedSetting[] | Refused | Waits,
  where: string,
  drawn: (one: ListedSetting) => boolean,
): readonly PaletteSetting[] => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? outcome.answer.filter(drawn).map((listed) => ({ listed, where }))
    : NO_SETTINGS;
};

export type SettingsFound = "every" | "phone";

const homeSettingsOf = (
  called: readonly ListedSetting[] | Refused | Waits,
  home: TendyId,
  found: SettingsFound,
): readonly PaletteSetting[] =>
  keptIn(
    called,
    HOME_NAME,
    (one) =>
      drawnOnThePage({ kind: "chosen", at: home })(one) &&
      (found === "every" || isPhoneJob(one.job.id)),
  );

export const useSettingsWhileOpen = (
  client: Client,
  home: TendyId,
  open: boolean,
  found: SettingsFound,
): readonly PaletteSetting[] => {
  const [settings, setSettings] = useState(NO_SETTINGS);
  useEffect(() => {
    setSettings(NO_SETTINGS);
    if (!open) return;
    const held = { open: true };
    if (found === "phone")
      void client.call("settings.list", {}).then((atHome) => {
        if (held.open) setSettings(homeSettingsOf(atHome, home, found));
      });
    else
      void Promise.all([
        client.call("settings.list", {}),
        client.call("settings.listHere", {}),
      ]).then(([atHome, here]) => {
        if (held.open)
          setSettings([
            ...homeSettingsOf(atHome, home, found),
            ...keptIn(
              here,
              machineHeadingOf(THIS_MACHINE_WORDS),
              drawnOnThePage(ON_THIS_MACHINE),
            ),
          ]);
      });
    return () => void (held.open = false);
  }, [client, home, open, found]);
  return settings;
};

const useDeviceSettings = (): DeviceSettings => {
  const reach = useContext(ReachContext);
  if (reach === null || reach.settings.kind === "every") return EVERY_SETTING;
  return {
    kind: "own",
    title: reach.settings.phone.words.title,
    native: reach.native.kind === "native",
    assistant: canAssist(reach.native),
  };
};

type Entry =
  | { readonly kind: "row"; readonly row: PaletteRow }
  | { readonly kind: "command"; readonly row: CommandRow };

const FIND = "Find a garden, a Tendy or a setting";

/** A phone finds in the gardens' own screen: the field stands at its head, and what was found takes the gardens' place. */
function Finding({
  slot,
  query,
  onQuery,
  onKeyDown,
  onClose,
  sections,
}: {
  readonly slot: HTMLElement;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onClose: () => void;
  readonly sections: readonly DrawnSection[];
}) {
  const listId = useId();
  return createPortal(
    <>
      <div className="flex min-w-0 flex-none items-center gap-1 pr-2">
        <GlyphPress
          mark={null}
          glyph="chevron_l"
          words="Back"
          keys={null}
          look="square"
          current={false}
          disabled={false}
          onPress={onClose}
        />
        <PaletteField
          title={FIND}
          placeholder="Garden, Tendy or setting"
          query={query}
          onQuery={onQuery}
          onKeyDown={onKeyDown}
          listId={listId}
          activeId={query === "" ? undefined : activeIn(sections)}
          className="min-h-11 flex-1 rounded-card border bg-paper"
        />
      </div>
      {query === "" ? null : (
        <div data-found="" className="contents">
          <PaletteList
            title={FIND}
            listId={listId}
            sections={sections}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1 pr-2"
          />
        </div>
      )}
    </>,
    slot,
  );
}

export function JumpPalette({
  find,
  draftingGarden,
  platform,
  layout,
  offered,
  view,
  query,
  onQuery,
  onRun,
  onCommand,
  onClose,
}: {
  /** On a phone, where the Find screen holds its field. */
  readonly find: HTMLElement | null;
  readonly draftingGarden: boolean;
  readonly platform: Platform;
  readonly layout: Layout;
  readonly offered: Offered;
  readonly view: PaletteView;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onRun: (row: PaletteRow, opens: Opens) => void;
  readonly onCommand: (command: ShellCommand) => void;
  readonly onClose: () => void;
}) {
  const [cursor, setCursor] = useState<string | null>(null);
  const ran = useRef(false);
  const pointerArmed = useRef(false);
  const pointer = usePointerMoves();
  const reveal = useRef<string | null>(null);
  const revealedQuery = useRef(query);
  const device = useDeviceSettings();
  const ordered = useOrderWhileOpen(
    withDeviceSettings(view, query, device).sections,
    query,
  );
  const actions = new Set(
    ordered.flatMap((section) => section.rows.map((row) => row.label)),
  );
  const commands = shellRows(query, {
    keys: useOnPhone() ? "none" : "pressed",
    layout,
    offered,
    draftingGarden,
  }).filter((row) => !actions.has(row.label));
  const flat: readonly Entry[] = [
    ...ordered.flatMap((section) =>
      section.rows.map((row): Entry => ({ kind: "row", row })),
    ),
    ...commands.map((row): Entry => ({ kind: "command", row })),
  ];
  const found =
    cursor === null ? -1 : flat.findIndex((entry) => entry.row.id === cursor);
  const selected = flat.length === 0 ? -1 : Math.max(found, 0);
  const selectedId = flat[selected]?.row.id;
  const run = (entry: Entry, opens: Opens) => {
    ran.current = true;
    if (entry.kind === "command") return onCommand(entry.row.command);
    onRun(entry.row, opens);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    pointerArmed.current = false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length === 0) return;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next =
        flat[(selected + delta + flat.length) % flat.length]?.row.id ?? null;
      reveal.current = next;
      setCursor(next);
      return;
    }
    if (
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    )
      return;
    event.preventDefault();
    const entry = flat[selected];
    if (entry !== undefined)
      run(entry, opensBeside(platform, event) ? "beside" : "here");
  };
  useEffect(() => {
    const queryChanged = revealedQuery.current !== query;
    revealedQuery.current = query;
    if (
      selectedId === undefined ||
      (!queryChanged && reveal.current !== selectedId)
    )
      return;
    reveal.current = null;
    document
      .getElementById(`palette-${selectedId}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [selectedId, query]);
  const hover = (id: string) => () => {
    if (pointerArmed.current) setCursor(id);
  };
  const sections = [
    ...ordered.map((section) => ({
      label: section.label,
      rows: section.rows.map((row) => ({
        id: optionId(row.id),
        icon: row.icon,
        label: <LabelText parts={row.parts} />,
        sub: row.sub,
        keys: null,
        depth: 0,
        disabled: false,
        selected: row.id === selectedId,
        onSelect: () => run({ kind: "row", row }, "here"),
        onHover: hover(row.id),
      })),
    })),
    {
      label: SHELL_SECTION,
      rows: commands.map((row) => ({
        id: optionId(row.id),
        icon: commandIcon(row.command),
        label: facedParts(row.label, row.parts),
        sub: "",
        keys: facedKey(row.keys),
        depth: 0,
        disabled: false,
        selected: row.id === selectedId,
        onSelect: () => run({ kind: "command", row }, "here"),
        onHover: hover(row.id),
      })),
    },
  ];
  const typed = (next: string): void => {
    setCursor(null);
    onQuery(next);
  };
  if (find !== null)
    return (
      <Finding
        slot={find}
        query={query}
        onQuery={typed}
        onKeyDown={onKeyDown}
        onClose={onClose}
        sections={sections}
      />
    );
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      className="fixed inset-0 z-[var(--z-dialog)] bg-scrim"
      data-palette=""
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onPointerMoveCapture={(event) => {
        pointerArmed.current = pointer.moved(event) !== null;
      }}
    >
      <div className="absolute left-1/2 top-[120px] -translate-x-1/2 touch:contents">
        <Palette
          title={view.title}
          placeholder={view.placeholder}
          query={query}
          onQuery={typed}
          onKeyDown={onKeyDown}
          onClose={layout !== "panes" ? onClose : null}
          sections={sections}
          returnsFocus={() => !ran.current}
          foot={
            <>
              <span className="inline-flex items-center gap-1">
                <Kbd>↑↓</Kbd> move
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>↵</Kbd> run
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>{printedFor("beside", "⌘")}</Kbd> open beside
              </span>
            </>
          }
        />
      </div>
    </ModalLayer>
  );
}
