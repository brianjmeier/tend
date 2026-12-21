import { memo, useState, type ReactNode } from "react";

import {
  sameJson,
  type After,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import type {
  Act,
  Acts,
  GardenChoice,
  TendyRowHead,
} from "../../../../../packages/view/src/index";
import type { Offered } from "../../../../../packages/view/src/offered";
import {
  DownloadsDialog,
  downloadsOf,
  useDownloads,
} from "../../files/downloads";
import { GardenPicker } from "../../kit/garden-picker";
import type { IconName } from "../../kit/icons";
import { MenuButton, menuGroups, type MenuItem } from "../../kit/menu";
import { useOffered } from "../../kit/offered";
import { WordsDialog, type WordsAsked } from "../../kit/words-dialog";
import { printedFor } from "../../shell/keys";
import { usePresses } from "../presses";
import { BoardLayoutDialog } from "./board-layout";
import { snoozeItems, SnoozeDialog } from "./snooze-menu";

export const terminalOf = (tendy: TendyId): Act => ({
  kind: "open",
  subject: { kind: "terminal", tendy },
});

export const movingWhy = (name: string, into: string): WordsAsked => ({
  title: `Move ${name} into ${into}?`,
  label: "Why",
  verb: "Ask to move",
  icon: "send",
  press: "primary",
});

const offeredOnly = <T,>(
  offered: boolean,
  items: readonly T[],
): readonly T[] => (offered ? items : []);

const stepItem = (
  tendy: TendyId,
  act: Acts,
  label: string,
  icon: IconName,
  after: After | null,
): readonly MenuItem[] =>
  after === null
    ? []
    : [
        {
          kind: "glyph",
          label,
          icon,
          onSelect: () => void act({ kind: "order", tendy, after }),
        },
      ];

const currentOf = (row: TendyRowHead): string =>
  row.moves.parents.find((choice) => choice.value === row.moves.parent)
    ?.label ?? row.place;

type Opens = {
  readonly downloads: number;
  readonly showLayout: () => void;
  readonly showDownloads: () => void;
  readonly growsIn: () => void;
  readonly pickDate: () => void;
};

const RENAME_KEY = printedFor("rename", "none");

const groupsOf = (
  row: TendyRowHead,
  home: boolean,
  act: Acts,
  offers: Offered,
  spot: string,
  opens: Opens,
): readonly (readonly MenuItem[])[] => {
  const terminal: readonly MenuItem[] = offeredOnly(offers.openTerminals, [
    {
      kind: "glyph",
      label: "Open terminal",
      icon: "terminal",
      onSelect: () => void act(terminalOf(row.id)),
    },
  ]);
  const yard = row.snooze.kind === "backyard";
  const layout: readonly MenuItem[] = offeredOnly(offers.boardLayout && !yard, [
    {
      kind: "glyph",
      label: "Board layout",
      icon: "grid",
      onSelect: opens.showLayout,
    },
  ]);
  const rename: readonly MenuItem[] = offeredOnly(offers.tendTendies && !yard, [
    {
      kind: "verb",
      label: "Rename",
      icon: "pencil",
      keys: RENAME_KEY,
      enabled: true,
      onSelect: () => void act({ kind: "rename", tendy: row.id, spot }),
    },
  ]);
  const downloads: readonly MenuItem[] =
    opens.downloads === 0
      ? []
      : [
          {
            kind: "glyph",
            label: `Downloads (${String(opens.downloads)})`,
            icon: "download",
            onSelect: opens.showDownloads,
          },
        ];
  const moves: readonly MenuItem[] = offeredOnly(offers.tendTendies && !home, [
    {
      kind: "choice",
      label: "Role",
      value: row.moves.role,
      options: row.moves.roles.map(({ value, label }) => ({
        value,
        label,
        onChoose: () =>
          void act({ kind: "takeRole", tendy: row.id, role: value }),
      })),
    },
    ...(row.moves.parents.length === 0
      ? []
      : [
          {
            kind: "valued",
            label: "Grows in",
            value: currentOf(row),
            onSelect: opens.growsIn,
          } as const,
        ]),
    ...stepItem(row.id, act, "Move up", "up", row.moves.up),
    ...stepItem(row.id, act, "Move down", "down", row.moves.down),
  ]);
  const snooze: readonly MenuItem[] = offeredOnly(
    offers.tendTendies,
    snoozeItems(row, act, opens.pickDate),
  );
  const ends: readonly MenuItem[] = offeredOnly(offers.tendTendies, [
    {
      kind: "glyph",
      label: "Start over",
      icon: "retry",
      onSelect: () => void act({ kind: "restart", tendy: row.id }),
    },
    ...(home || yard
      ? []
      : [
          {
            kind: "glyph",
            label: "Archive",
            icon: "archive",
            onSelect: () => void act({ kind: "archive", tendy: row.id }),
          } as const,
        ]),
  ]);
  return [
    [...terminal, ...rename, ...layout, ...downloads],
    moves,
    snooze,
    ends,
  ];
};

type Asking =
  | { readonly kind: "none" }
  | { readonly kind: "layout" }
  | { readonly kind: "downloads" }
  | { readonly kind: "garden" }
  | { readonly kind: "why"; readonly into: GardenChoice }
  | { readonly kind: "snooze" };

export type TendyMenu = {
  readonly groups: readonly (readonly MenuItem[])[];
  readonly held: ReactNode;
};

export function useTendyMenu(
  row: TendyRowHead | null,
  home: boolean,
  spot: string,
): TendyMenu {
  const act = usePresses().send;
  const offers = useOffered();
  const shelf = useDownloads();
  const [asking, setAsking] = useState<Asking>({ kind: "none" });
  if (row === null) return { groups: [], held: null };
  const close = () => setAsking({ kind: "none" });
  const groups = groupsOf(row, home, act, offers, spot, {
    downloads: downloadsOf(shelf, row.id).length,
    showLayout: () => setAsking({ kind: "layout" }),
    showDownloads: () => setAsking({ kind: "downloads" }),
    growsIn: () => setAsking({ kind: "garden" }),
    pickDate: () => setAsking({ kind: "snooze" }),
  });
  const held = (
    <>
      {asking.kind === "layout" ? (
        <BoardLayoutDialog key={row.id} row={row} close={close} />
      ) : null}
      {asking.kind === "downloads" && shelf !== null ? (
        <DownloadsDialog
          tendy={row.id}
          name={row.name}
          view={shelf}
          onClose={close}
        />
      ) : null}
      {asking.kind === "snooze" ? (
        <SnoozeDialog
          tendy={row.id}
          name={row.name}
          act={act}
          onClose={close}
        />
      ) : null}
      {asking.kind === "garden" ? (
        <GardenPicker
          title={`Move ${row.name} into…`}
          choices={row.moves.parents}
          current={row.moves.parent}
          onPick={(into) => setAsking({ kind: "why", into })}
          onCancel={close}
        />
      ) : null}
      {asking.kind === "why" ? (
        <WordsDialog
          asked={movingWhy(row.name, asking.into.label)}
          onCancel={close}
          onSend={(why) => {
            close();
            void act({
              kind: "move",
              tendy: row.id,
              parent: asking.into.value,
              why,
            });
          }}
        />
      ) : null}
    </>
  );
  return { groups, held };
}

export const RowMenu = memo(
  function RowMenu({
    row,
    spot,
  }: {
    readonly row: TendyRowHead;
    readonly spot: string;
  }) {
    const menu = useTendyMenu(row, false, spot);
    const items = menuGroups(...menu.groups);
    return (
      <>
        {items.length === 0 ? null : (
          <MenuButton
            items={items}
            label={`More: ${row.name}`}
            width={280}
            disabled={false}
          />
        )}
        {menu.held}
      </>
    );
  },
  (prev, next) => prev.spot === next.spot && sameJson(prev.row, next.row),
);
