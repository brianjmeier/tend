import { useState } from "react";

import {
  SettingId,
  type Json,
  type ListedSetting,
  type MachineEntry,
  type MachineLink,
} from "../../../../packages/protocol/src/index";
import {
  linkedMachinesOf,
  linkedNamed,
  linkedWithout,
  nameTaken,
  unlinkLines,
  type HostOffer,
  type HostsRead,
  type LinkedRow,
  type LinkedSeen,
  type LinkStage,
} from "../../../../packages/view/src/set-up";
import { Confirm, type Confirmed } from "../kit/confirm";
import { LastHeard } from "../kit/heard";
import { cx, Icon } from "../kit/icons";
import { PressMenu, type MenuItem } from "../kit/menu";
import { FOCUS_RING, Press, pressClass, TYPED } from "../kit/primitives";
import type { RowAt } from "./row-at";
import { shown } from "./edits";
import { Note } from "./note";
import { ROW } from "./row";
import type { DeclaredState } from "./use-declared";
import { useHosts, type ReadHosts } from "./use-hosts";

export const MACHINES_LINKED = SettingId.spelled("machines.linked");

export type LinkingPlace =
  | {
      readonly kind: "here";
      readonly links: readonly MachineLink[];
      readonly entries: readonly MachineEntry[];
    }
  | { readonly kind: "away"; readonly machine: string }
  | { readonly kind: "none" };

type Seeing = Exclude<LinkingPlace, { readonly kind: "none" }>;

type Naming = { readonly host: string; readonly why: string };

const NOT_ASKED: ReadHosts = async (): Promise<HostsRead> => ({
  kind: "reading",
});

const seenOf = (linking: Seeing): LinkedSeen =>
  linking.kind === "here"
    ? { kind: "here", links: linking.links, entries: linking.entries }
    : { kind: "away", machine: linking.machine };

function StageWords({ stage }: { readonly stage: LinkStage | null }) {
  if (stage === null) return null;
  if (stage.kind === "connected")
    return <span className="flex-none text-meta text-muted">connected</span>;
  if (stage.kind === "notConnected")
    return <LastHeard words={stage.heard} className="" />;
  return null;
}

function StageLine({ stage }: { readonly stage: LinkStage | null }) {
  if (stage?.kind === "connecting")
    return (
      <p
        role="status"
        className="m-0 break-words pb-1 row-inset-6 text-meta text-muted"
      >
        {stage.words}
      </p>
    );
  if (stage?.kind === "failed")
    return (
      <p
        role="alert"
        className="m-0 break-words pb-1 row-inset-6 text-meta text-red"
      >
        {stage.words}
      </p>
    );
  return null;
}

function MachineRow({
  row,
  onRemove,
}: {
  readonly row: LinkedRow;
  readonly onRemove: (() => void) | null;
}) {
  return (
    <div data-linked-machine={row.machine}>
      <div className={ROW}>
        <span className="flex text-muted" aria-hidden="true">
          <Icon name="machine" size={14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="break-words font-medium">{row.machine}</span>
          <span className="break-all font-mono text-fact text-muted">
            {row.host}
          </span>
        </span>
        <StageWords stage={row.stage} />
        {onRemove === null ? null : (
          <button
            type="button"
            aria-label={`Remove ${row.machine}`}
            className={pressClass("ghost")}
            onClick={onRemove}
          >
            <Icon name="x" size={14} />
            Remove
          </button>
        )}
      </div>
      <StageLine stage={row.stage} />
      {row.handOff === null ? null : (
        <p
          role="alert"
          className="m-0 break-words pb-1 row-inset-6 text-meta text-red"
        >
          {row.handOff}
        </p>
      )}
    </div>
  );
}

function NameField({
  naming,
  onLink,
  onCancel,
}: {
  readonly naming: Naming;
  readonly onLink: (name: string) => void;
  readonly onCancel: () => void;
}) {
  const [name, setName] = useState("");
  return (
    <div data-naming={naming.host} className="flex flex-col gap-2 py-2">
      <p role="alert" className="m-0 break-words text-meta text-red">
        {naming.why}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          {...TYPED}
          aria-label={`Name for ${naming.host}`}
          className={cx(
            "h-7 min-w-[180px] rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink",
            FOCUS_RING,
          )}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              onLink(name);
          }}
        />
        <button
          type="button"
          aria-label={`Link ${naming.host}`}
          className={pressClass("primary")}
          onClick={() => onLink(name)}
        >
          <Icon name="plus" size={14} />
          Link
        </button>
        <Press kind="quiet" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  );
}

const offerItem = (
  offer: HostOffer,
  onChoose: (offer: HostOffer) => void,
): MenuItem => ({
  kind: "glyph",
  label: offer.host,
  icon: "machine",
  onSelect: () => onChoose(offer),
});

export function LinkedMachineRows({
  listed,
  state,
  at,
  linking,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: RowAt;
  readonly linking: Seeing;
}) {
  const { setting } = listed;
  const hosts = useHosts(linking.kind === "here" ? at.calls.hosts : NOT_ASKED);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [removing, setRemoving] = useState<LinkedRow | null>(null);
  const value: Json = shown(listed, state.edits.get(setting.id), at.here).value;
  const view = linkedMachinesOf(value, seenOf(linking), hosts, at.facts.now);

  const link = async (name: string, host: string): Promise<void> => {
    setNaming(null);
    const told = await state.save(setting, linkedNamed(value, name, host));
    if (told?.tone === "error") state.refuse(setting, told.words);
  };

  const named = (name: string, host: string): void => {
    if (name.trim() === "") return;
    const taken = nameTaken(value, name);
    if (taken === null) void link(name, host);
    else setNaming({ host, why: taken });
  };

  const choose = (offer: HostOffer): void => {
    if (offer.taken === null) void link(offer.name, offer.host);
    else setNaming({ host: offer.host, why: offer.taken });
  };

  const remove = (row: LinkedRow, by: Confirmed): void => {
    setRemoving(null);
    state.write(setting, {
      kind: "confirmed",
      edit: { kind: "value", value: linkedWithout(value, row.machine) },
      by,
    });
  };

  const items: readonly MenuItem[] = [
    ...view.offers.map((offer) => offerItem(offer, choose)),
    ...view.notes.map((words): MenuItem => ({ kind: "note", label: words })),
  ];
  return (
    <div data-setting={setting.id} data-linked-machines="">
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 break-words font-semibold">
          {setting.label}
        </span>
        {view.changes ? (
          <PressMenu
            kind="quiet"
            label="Add a machine"
            menuLabel="Add a machine"
            word="Add a machine"
            glyph={<Icon name="plus" size={14} />}
            width={300}
            items={items}
          />
        ) : null}
      </div>
      {view.changes
        ? null
        : view.notes.map((words) => (
            <p key={words} className="m-0 py-2 text-meta text-muted">
              {words}
            </p>
          ))}
      {view.refused === null ? null : (
        <p role="alert" className="m-0 break-words py-2 text-meta text-red">
          {view.refused}
        </p>
      )}
      {view.none === null ? null : (
        <p className="m-0 py-2 text-meta text-muted">{view.none}</p>
      )}
      {view.rows.map((row) => (
        <MachineRow
          key={row.machine}
          row={row}
          onRemove={view.changes ? () => setRemoving(row) : null}
        />
      ))}
      {naming === null ? null : (
        <NameField
          key={naming.host}
          naming={naming}
          onLink={(name) => named(name, naming.host)}
          onCancel={() => setNaming(null)}
        />
      )}
      <Note notice={state.notes.get(setting.id) ?? null} />
      {removing === null ? null : (
        <Confirm
          title={`Remove ${removing.machine}?`}
          verb={`Remove ${removing.machine}`}
          icon="x"
          press="danger"
          onConfirm={(by) => remove(removing, by)}
          onCancel={() => setRemoving(null)}
        >
          {unlinkLines(removing).map((line) => (
            <p key={line} className="m-0 pb-1">
              {line}
            </p>
          ))}
        </Confirm>
      )}
    </div>
  );
}
