import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { SettingRow } from "../../../../../../packages/kit/src/parts/settingrow/settingrow";
import {
  idRefusalWords,
  TendyId,
  type ListedSetting,
  type RoleId,
  type SettingId,
} from "../../../../../../packages/protocol/src/index";
import {
  homeOf,
  type Choice,
  type Data,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { isHiddenBackyard } from "../../../../../../packages/view/src/backyards";
import {
  machineWords,
  namedMachinesOf,
  satAtWordsIn,
  secretWords,
} from "../../../../../../packages/view/src/machines";
import { programItems } from "../../../settings/declared";
import { mapRolesOf } from "../../../settings/fallbacks";
import type { WrittenIn } from "../../../settings/asked-change";
import { gardensOf } from "../../../settings/gardens";
import {
  machinesNamed,
  useMachineReads,
} from "../../../settings/machine-picks";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
  writtenIn,
  type SettingsReaders,
} from "../../../settings/readers";
import type { GardenRowAt, HeldWas } from "../../../settings/row-at";
import { without, type Edit } from "../../../settings/edits";
import type { Notice } from "../../../kit/refusal";
import type { DeclaredState } from "../../../settings/use-declared";
import type { ViewerClock } from "../../../transcript/turn-time";
import { Reading, type Live } from "../../live";
import {
  useSettingsPort,
  useSettingsReaders,
  type SectionCalls,
} from "../../settings-port";
import { useWindowPorts } from "../../window";
import { drawn } from "../drawing";
import {
  gardenPlaces,
  PLACE_CALLS_NONE,
  type GardenPlaces,
  type PlaceFacts,
} from "../settings/places";
import { ByKind, routesPicks, standsApart } from "./by-kind";
import type { Stashes } from "../../../composer/stash";

export type SettingsAt = {
  readonly readers: SettingsReaders;
  readonly facts: PlaceFacts;
  readonly places: GardenPlaces;
  readonly moved: unknown;
  readonly here: TendyId | null;
};

const NO_HOME = { words: "Settings appear once Home is here." };

const homeIn = (live: Live): Tendy | null => homeOf(live.data);

const factsOf = (
  data: Data,
  home: Tendy,
  now: number,
  viewer: ViewerClock,
): PlaceFacts => {
  const roles: readonly Choice<RoleId>[] = data.roles
    .filter((role) => role.pickable)
    .map((role) => ({ value: role.id, label: role.name }));
  const known = gardensOf(data);
  return {
    home: home.id,
    homeOn: machineWords(home.machine),
    gardens: known.filter((one) => !isHiddenBackyard(data, one.id)),
    known,
    secrets: secretWords(data),
    satAt: satAtWordsIn(data),
    machines: namedMachinesOf(data),
    roles,
    mapRoles: mapRolesOf(data.roles),
    now,
    viewer,
  };
};

const useSettingsAt = (
  sections: SectionCalls | null,
  machine: string | null,
  facts: PlaceFacts,
  moved: unknown,
  here: TendyId | null,
  stashes: Stashes,
): SettingsAt => {
  const readers = useSettingsReaders();
  const calls = useMemo(
    () => (sections === null ? PLACE_CALLS_NONE : sections.places(machine)),
    [sections, machine],
  );
  return {
    readers,
    facts,
    places: gardenPlaces(calls, facts, readers, stashes),
    moved,
    here,
  };
};

function LiveAt({
  home,
  live,
  children,
}: {
  readonly home: Tendy;
  readonly live: Live;
  readonly children: (at: SettingsAt) => ReactNode;
}) {
  const port = useSettingsPort();
  const { viewer, stashes } = useWindowPorts();
  const machine =
    live.data.machines.find((one) => one.kind === "here")?.machine ?? null;
  return children(
    useSettingsAt(
      port.kind === "open" ? port.sections : null,
      machine,
      factsOf(live.data, home, live.now, viewer),
      live.data,
      live.here,
      stashes,
    ),
  );
}

export function FromLive({
  children,
}: {
  readonly children: (at: SettingsAt) => ReactNode;
}) {
  return (
    <Reading find={homeIn} missing={NO_HOME}>
      {(home, live) => (
        <LiveAt home={home} live={live}>
          {children}
        </LiveAt>
      )}
    </Reading>
  );
}

export const HOME_GARDEN = "home";

export type GardenNamed =
  | { readonly kind: "garden"; readonly garden: TendyId }
  | { readonly kind: "refused"; readonly why: string };

export const gardenNamed = (
  places: GardenPlaces,
  garden: string,
): GardenNamed => {
  if (garden === HOME_GARDEN) return { kind: "garden", garden: places.home };
  const parsed = TendyId.parse(garden);
  return parsed.kind === "id"
    ? { kind: "garden", garden: parsed.id }
    : {
        kind: "refused",
        why: `This names no garden: ${idRefusalWords(parsed.refusal)}.`,
      };
};

export function Refused({ why }: { readonly why: string }) {
  return (
    <p role="alert" className="m-0 py-1 break-words text-meta text-red">
      {why}
    </p>
  );
}

export const useRouted = (
  state: DeclaredState,
  at: GardenRowAt,
  routes: boolean,
) =>
  useMachineReads(
    at.garden.readPicks,
    routes
      ? machinesNamed(
          at.facts.machines.map((one) => one.value),
          programItems(state.listing),
        )
      : [],
    // Filtering by section creates a new wrapper on every render. The
    // listed rows retain their identity until the next daemon answer.
    state.listing.kind === "read"
      ? state.listing.listed.find(routesPicks)
      : state.listing,
  );

export type Held = {
  readonly edit: Edit;
  readonly was: HeldWas;
  readonly onEdit: (edit: Edit) => void;
};

const REVIEWER_ON_THE_PAGE =
  "A reviewer is chosen on the settings page: this card changes only the settings it proposes.";

const heldAt = (at: GardenRowAt, was: HeldWas): GardenRowAt => ({
  ...at,
  drawn: { kind: "held", was },
  garden: {
    ...at.garden,
    reviewer: { ...at.garden.reviewer, keep: async () => REVIEWER_ON_THE_PAGE },
  },
});

const heldIn = (
  state: DeclaredState,
  id: string,
  held: Held,
  notes: ReadonlyMap<SettingId, Notice>,
  note: (id: SettingId, notice: Notice | null) => void,
): DeclaredState => ({
  ...state,
  edits: new Map(state.edits).set(id as SettingId, held.edit),
  notes,
  write: async (_setting, written) => {
    held.onEdit(written.kind === "confirmed" ? written.edit : written);
    return null;
  },
  save: async (_setting, value) => {
    held.onEdit({ kind: "value", value });
    return null;
  },
  replaceSecret: async () => false,
  removeSecret: async () => false,
  refuse: (setting, why) => note(setting.id, { words: why, tone: "error" }),
  unsay: (setting) => note(setting.id, null),
});

const listedIn = (
  { listing }: Pick<DeclaredState, "listing">,
  id: string,
): ListedSetting | null =>
  listing.kind === "read"
    ? (listing.listed.find((one) => one.setting.id === id) ?? null)
    : null;

export type ListedHere =
  | { readonly kind: "reading" }
  | {
      readonly kind: "listed";
      readonly listed: ListedSetting;
      readonly at: WrittenIn;
    }
  | { readonly kind: "unlisted"; readonly at: WrittenIn };

export const useListed = (
  at: SettingsAt,
  garden: TendyId,
  id: string,
): ListedHere => {
  const named = at.places.atOf(garden);
  const state = useGardenSettings(
    at.readers,
    named,
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  if (state.listing.kind === "reading") return { kind: "reading" };
  const listed = listedIn(state, id);
  const there = writtenIn(named, state.listing);
  return listed === null
    ? { kind: "unlisted", at: there }
    : { kind: "listed", listed, at: there };
};

function RowIn({
  at,
  garden,
  id,
  held,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly id: string;
  readonly held: Held | null;
}) {
  const named = at.places.atOf(garden);
  const live = useGardenSettings(
    at.readers,
    named,
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const [notes, setNotes] = useState<ReadonlyMap<SettingId, Notice>>(new Map());
  const note = (one: SettingId, notice: Notice | null) =>
    setNotes(
      notice === null ? without(notes, one) : new Map(notes).set(one, notice),
    );
  const state = held === null ? live : heldIn(live, id, held, notes, note);
  const rowAt =
    held === null
      ? at.places.rowAtOf(garden)
      : heldAt(at.places.rowAtOf(garden), held.was);
  const listed = listedIn(state, id);
  const picks = useRouted(state, rowAt, listed !== null && routesPicks(listed));
  const body = (): ReactNode => {
    if (state.listing.kind === "reading")
      return (
        <p className="m-0 py-2 text-meta text-muted">{`Reading ${named.name}'s settings.`}</p>
      );
    if (state.listing.kind === "refused")
      return <Refused why={state.listing.why} />;
    if (listed === null)
      return (
        <p className="m-0 py-2 break-words text-meta text-muted">{`${named.name} declares no setting ${id}.`}</p>
      );
    const row = (
      <ByKind listed={listed} state={state} at={rowAt} picks={picks} />
    );
    if (!standsApart(listed)) return row;
    return (
      <>
        <span className="pt-2 text-row-title font-semibold text-ink">
          {listed.setting.label}
        </span>
        {row}
      </>
    );
  };
  const shown = useRef<HTMLDivElement | null>(null);
  const [follows, setFollows] = useState(false);
  useLayoutEffect(() => {
    const before = shown.current?.previousElementSibling;
    setFollows(
      before instanceof HTMLElement &&
        before.dataset["settingGarden"] === garden,
    );
  });
  return (
    <div
      ref={shown}
      data-setting-row={id}
      data-setting-garden={garden}
      className="flex w-full min-w-0 flex-col [&:last-child_[data-setting]]:border-b-0"
    >
      {held !== null || follows ? null : (
        <p
          data-setting-garden-name=""
          className="m-0 pt-2 break-words text-group text-muted"
        >
          {named.name}
        </p>
      )}
      {body()}
    </div>
  );
}

export function SettingRowAt({
  at,
  garden,
  id,
}: {
  readonly at: SettingsAt;
  readonly garden: string;
  readonly id: string;
}) {
  const named = gardenNamed(at.places, garden);
  return named.kind === "refused" ? (
    <Refused why={named.why} />
  ) : (
    <RowIn at={at} garden={named.garden} id={id} held={null} />
  );
}

export function HeldSettingRow({
  at,
  garden,
  id,
  held,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly id: string;
  readonly held: Held;
}) {
  return <RowIn at={at} garden={garden} id={id} held={held} />;
}

export const DrawnSettingRow = drawn(SettingRow, ({ props }) => (
  <FromLive>
    {(at) => <SettingRowAt at={at} garden={props.garden} id={props.id} />}
  </FromLive>
));
