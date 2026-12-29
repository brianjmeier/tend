import { useContext, useRef, useState, type ReactNode } from "react";

import {
  replacedWords,
  MODEL_DEFAULTS,
  sameJson,
  type DrawnControl,
  type From,
  type ItemField,
  type Json,
  type ListControl,
  type ListedSetting,
  type ListItem,
  type Setting,
} from "../../../../packages/protocol/src/index";
import { capitalised } from "../../../../packages/view/src/asks";
import { useFieldDescription } from "../kit/field-description";
import { typedOf } from "../../../../packages/view/src/item-fields";
import { HOME_NAME } from "../../../../packages/view/src/index";
import { Press, TYPED } from "../kit/primitives";
import { cx } from "../kit/icons";
import type { Notice } from "../kit/refusal";
import { Confirm, type Confirmed } from "../kit/confirm";
import { useScroll } from "../transcript/scroll";
import {
  editOf,
  isHere,
  ownEdit,
  shown,
  shownItems,
  takesUnheard,
  type Shown,
} from "./edits";
import { ABOVE_UNREAD } from "./asked-change";
import { FallbackMaps, type KeptMap } from "./fallbacks";
import { BannedModelsEditor, type KeptBan } from "./banned-models";
import { ListRows } from "./list-items";
import type { MachinePicks } from "./machine-picks";
import { Note } from "./note";
import { ApprovalList, ApprovalTime } from "./landing-approval";
import { SecretEntry } from "../kit/secret-entry";
import { SET_HERE, type Mark } from "../kit/source-mark";
import { Fold } from "../kit/fold";
import { GlyphPress } from "../kit/glyph-press";
import { MarkedLabel, RowLabel, subLine } from "./row-label";
import { JsonCode } from "./json-code";
import { HeldNumber } from "./held-number";
import { pickedField } from "./kind-fields";
import type { DeclaredState, Listing } from "./use-declared";
import { ROW_LINE, SETTING, WIDE_FIELD } from "./row";
import { OVERLAY_ALLOWED_SETTING } from "../../../../packages/protocol/src/overlay";
import { readsAsAllowed } from "../../../../packages/tend/src/allowed-apps";
import {
  addsToWords,
  HomeAwayShown,
  SAFETY_RULES,
  withRefusalWords,
} from "./safety-row";
import { ImportRules } from "./import-rules";
import { isSafetys } from "./safetys";
import {
  fieldPlaceOf,
  offersOf,
  type GardenRowAt,
  type HeldWas,
  type RowAt,
} from "./row-at";
import { useKeptAt } from "./kept-entry";

export function TextField({
  setting,
  control,
  value,
  onCommit,
  onPutBack,
}: {
  readonly setting: Setting;
  readonly control: DrawnControl;
  readonly value: string;
  readonly onCommit: (value: string) => Promise<Notice | null>;
  readonly onPutBack: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const last = useRef(0);
  const commit = async (): Promise<void> => {
    const typed = draft === null ? null : typedOf(control, draft);
    setRefused(null);
    if (typed === null || typed === value) return setDraft(null);
    const mine = (last.current += 1);
    const told = await onCommit(typed);
    if (mine !== last.current) return;
    if (told?.tone === "error") {
      setRefused(draft);
      return setDraft((now) => now ?? draft);
    }
    setRefused(null);
    setDraft((now) => (now === draft ? null : now));
  };
  const left = (): void => {
    if (draft === null || draft !== refused) void commit();
  };
  const shown = draft ?? value;
  return (
    <input
      type="text"
      {...TYPED}
      aria-label={setting.label}
      aria-description={useFieldDescription()}
      className={WIDE_FIELD}
      value={shown}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={left}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") void commit();
        if (event.key === "Escape" && draft !== null) {
          event.preventDefault();
          event.stopPropagation();
          last.current += 1;
          setDraft(null);
          setRefused(null);
          onPutBack();
        }
      }}
    />
  );
}

type Field = { readonly wide: boolean; readonly drawn: ReactNode };

const fieldOf = ({
  listed,
  control,
  now,
  state,
  at,
}: {
  readonly listed: ListedSetting;
  readonly control: DrawnControl;
  readonly now: Shown;
  readonly state: DeclaredState;
  readonly at: RowAt;
}): Field => {
  const { setting } = listed;
  const choose = (value: Json): Promise<Notice | null> =>
    state.write(setting, editOf(listed, value, at.here));
  if (takesUnheard(listed, state.edits.get(setting.id)))
    return {
      wide: true,
      drawn: (
        <p
          data-held-value=""
          className="m-0 min-w-0 basis-full text-ui text-ink"
        >
          {capitalised(ABOVE_UNREAD)}
        </p>
      ),
    };
  if (
    control.kind === "json" &&
    at.marks !== "machine" &&
    at.drawn.kind === "held"
  )
    return { wide: true, drawn: <JsonCode value={now.value} /> };
  if (control.kind === "json")
    return {
      wide: true,
      drawn: (
        <Fold
          summary="Show as JSON"
          voice="meta"
          className="w-full pb-1"
          marks={{}}
          opens={false}
        >
          <div className="pt-1.5">
            <JsonCode value={now.value} />
          </div>
        </Fold>
      ),
    };
  if (control.kind === "count" || control.kind === "duration")
    return {
      wide: false,
      drawn: (
        <HeldNumber
          value={now.value}
          pending={state.edits.has(setting.id)}
          onChoose={choose}
          onPutBack={() => state.unsay(setting)}
        >
          {(value, onChoose) =>
            pickedField({
              label: setting.label,
              control,
              value,
              place: fieldPlaceOf(at),
              onChoose,
            })
          }
        </HeldNumber>
      ),
    };
  if (
    at.marks !== "machine" &&
    at.drawn.kind === "live" &&
    control.kind === "text" &&
    typeof now.value === "string"
  ) {
    const props = { label: setting.label, value: now.value, choose };
    const key = JSON.stringify([at.here.at, setting.id, now.value]);
    if (setting.id === "pr.nothingWithoutYou")
      return {
        wide: true,
        drawn: <ApprovalTime key={key} {...props} now={at.facts.now} />,
      };
    if (setting.id === "pr.approvalChecks" || setting.id === "pr.hazardPaths")
      return {
        wide: true,
        drawn: (
          <ApprovalList
            key={at.here.at}
            {...props}
            paths={setting.id === "pr.hazardPaths"}
          />
        ),
      };
  }
  const picked = pickedField({
    label: setting.label,
    control,
    value: now.value,
    place: fieldPlaceOf(at),
    onChoose: (value) => void choose(value),
  });
  if (picked === null)
    return {
      wide: true,
      drawn: (
        <TextField
          setting={setting}
          control={control}
          value={typeof now.value === "string" ? now.value : ""}
          onCommit={choose}
          onPutBack={() => state.unsay(setting)}
        />
      ),
    };
  return { wide: false, drawn: picked };
};

const HEAD = cx(ROW_LINE, "flex-wrap");

function End({ children }: { readonly children: ReactNode }) {
  return (
    <span className="flex min-w-0 max-w-full flex-none justify-end gap-2.5">
      {children}
    </span>
  );
}

export const asWords = (name: string): string => `as ${name}`;

const sourceOf = (from: From, at: RowAt): Mark | null => {
  if (at.marks === "machine" || from.kind === "unheard") return null;
  if (from.kind === "machine")
    return { words: `on ${at.facts.satAt}`, tone: "plain" };
  if (isHere(from, at.here)) return { words: SET_HERE, tone: "accent" };
  return {
    words: asWords(from.kind === "chosen" ? at.nameOf(from.at) : HOME_NAME),
    tone: "plain",
  };
};

const uncountedOf = (
  listed: ListedSetting,
  from: From,
  at: RowAt,
): Mark | null =>
  isSafetys(listed) && from.kind === "chosen"
    ? {
        words: `${at.nameOf(from.at)}'s, does not count here`,
        tone: "plain",
      }
    : null;

export const markOf = (from: From, at: RowAt): Mark | null =>
  at.marks === "garden" && at.drawn.kind === "live" ? sourceOf(from, at) : null;

export function Was({ was }: { readonly was: HeldWas }) {
  return (
    <>
      {was.words === null ? null : <s>{was.words}</s>}
      {was.changed ? (
        <span className="font-semibold text-accent-text">
          {was.words === null ? CHANGED_BY_YOU : ` ${CHANGED_BY_YOU}`}
        </span>
      ) : null}
    </>
  );
}

const CHANGED_BY_YOU = "changed by you";

function SettingLabel({
  label,
  from,
  at,
}: {
  readonly label: string;
  readonly from: From;
  readonly at: RowAt;
}) {
  if (at.marks === "machine" || at.drawn.kind === "live")
    return <MarkedLabel label={label} mark={markOf(from, at)} />;
  const { was } = at.drawn;
  return (
    <RowLabel
      label={label}
      sub={was.words === null && !was.changed ? null : <Was was={was} />}
    />
  );
}

const NOT_HEARD: Mark = { words: "not heard from", tone: "plain" };

function RowNote({
  setting,
  state,
}: {
  readonly setting: Setting;
  readonly state: DeclaredState;
}) {
  return <Note notice={state.notes.get(setting.id) ?? null} />;
}

type SecretPress = "resting" | "replacing" | "removing";

const REMOVED =
  "Every garden reads it from Home. It is removed from this machine, and a Tendy asks you for it again when one needs it.";

export function SecretRow({
  listed,
  state,
  at,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: RowAt;
}) {
  const { setting } = listed;
  const [pressed, setPressed] = useState<SecretPress>("resting");
  if (!isHere(listed.from, at.here)) return null;
  const replace = async (value: string): Promise<void> => {
    if (await state.replaceSecret(setting, value)) setPressed("resting");
  };
  const remove = (by: Confirmed): void => {
    setPressed("resting");
    void state.removeSecret(setting, by);
  };
  return (
    <div data-setting={setting.id} className={SETTING}>
      <div className={HEAD}>
        <RowLabel
          label={setting.label}
          sub={subLine([at.facts.secrets, `used by ${listed.heading}`])}
        />
        {pressed === "replacing" ? null : (
          <End>
            <GlyphPress
              glyph="swap"
              words={`Replace ${setting.label}`}
              keys={null}
              look="row"
              current={false}
              disabled={false}
              onPress={() => setPressed("replacing")}
            />
            <GlyphPress
              glyph="trash"
              words={`Remove ${setting.label}`}
              keys={null}
              look="row"
              current={false}
              disabled={false}
              onPress={() => setPressed("removing")}
            />
          </End>
        )}
      </div>
      {pressed === "replacing" ? (
        <SecretEntry
          label={setting.label}
          onSave={replace}
          onCancel={() => setPressed("resting")}
        />
      ) : null}
      {pressed === "removing" ? (
        <Confirm
          title={`Remove ${setting.label} from ${at.name}?`}
          verb="Remove"
          icon="trash"
          press="danger"
          onConfirm={remove}
          onCancel={() => setPressed("resting")}
        >
          {REMOVED}
        </Confirm>
      ) : null}
      <RowNote setting={setting} state={state} />
    </div>
  );
}

export function SecretAway({
  listed,
  at,
  machine,
}: {
  readonly listed: ListedSetting;
  readonly at: RowAt;
  readonly machine: string;
}) {
  const { setting } = listed;
  if (!isHere(listed.from, at.here)) return null;
  return (
    <div data-setting={setting.id} className={SETTING}>
      <div className={HEAD}>
        <RowLabel label={setting.label} sub={at.facts.secrets} />
      </div>
      <p className="m-0 pb-1 text-meta text-muted">{`Replaced on ${machine} itself.`}</p>
    </div>
  );
}

export function ValueRow({
  listed,
  control,
  state,
  at,
  below,
}: {
  readonly listed: ListedSetting;
  readonly control: DrawnControl;
  readonly state: DeclaredState;
  readonly at: RowAt;
  readonly below: ReactNode;
}) {
  const { setting } = listed;
  const now = shown(listed, state.edits.get(setting.id), at.here);
  const field = fieldOf({ listed, control, now, state, at });
  return (
    <div data-setting={setting.id} className={SETTING}>
      <div className={HEAD}>
        <SettingLabel label={setting.label} from={now.from} at={at} />
        {field.wide ? field.drawn : <End>{field.drawn}</End>}
      </div>
      {below}
      <RowNote setting={setting} state={state} />
    </div>
  );
}

const replacedLine = (listed: ListedSetting, at: RowAt): string | null =>
  listed.chosen &&
  !Array.isArray(listed.setting.value) &&
  listed.above.kind === "chosen"
    ? replacedWords(at.nameOf(listed.above.at)).today
    : null;

const addsToLine = (
  listed: ListedSetting,
  at: RowAt,
  replaced: string | null,
): string | null =>
  listed.setting.id === SAFETY_RULES &&
  replaced === null &&
  at.here.kind === "chosen" &&
  listed.above.kind === "chosen"
    ? addsToWords(at.nameOf(listed.above.at))
    : null;

const UNREADABLE =
  "These rules cannot be read, because they were kept in an older shape that holds something other than rules.";

const UNREAD_APP =
  "Tend cannot read this one, so it allows nothing. Remove it. A card asks you again when a Tendy needs the app.";

const removedWords = (above: From, at: RowAt): string => {
  const after =
    above.kind === "chosen"
      ? `the rules from ${at.nameOf(above.at)} apply here`
      : "no rules apply here, so Safety asks the reviewer about every call";
  return `Until they are removed, every call here is refused. Once they are removed, ${after}.`;
};

const refusalWords = (
  listed: ListedSetting,
  from: From,
  at: RowAt,
  homeAway: boolean,
): ((plain: string) => string) => {
  if (at.marks === "home")
    return (plain) =>
      homeAway
        ? `${plain}. On this computer only Allow once gets past it`
        : plain;
  const allowedBy = (where: string) => () =>
    `Refuse, unless a more exact rule ${where} allows`;
  if (isHere(from, at.here)) return allowedBy("here");
  if (from.kind === "machine") return allowedBy(`on ${at.facts.satAt}`);
  if (from.kind !== "chosen") return (plain) => plain;
  return listed.passes === null
    ? allowedBy(`of ${at.nameOf(from.at)}'s`)
    : () => "Refuse, whatever a rule here allows";
};

const unreadable = (listed: ListedSetting): boolean =>
  !Array.isArray(listed.setting.value) &&
  listed.items?.length === 1 &&
  sameJson(listed.items[0]!.value, listed.setting.value);

export function ListRow({
  listed,
  control,
  state,
  at,
}: {
  readonly listed: ListedSetting;
  readonly control: ListControl;
  readonly state: DeclaredState;
  readonly at: RowAt;
}) {
  const { setting } = listed;
  const keptAt = useKeptAt(at, setting.id);
  const replaced = replacedLine(listed, at);
  const adds = addsToLine(listed, at, replaced);
  const own = isHere(listed.from, at.here);
  const isAllowedApps = setting.id === OVERLAY_ALLOWED_SETTING;
  const homeAway = useContext(HomeAwayShown);
  const fieldsOf = (from: From): readonly ItemField[] =>
    setting.id === SAFETY_RULES
      ? withRefusalWords(
          control.fields,
          refusalWords(listed, from, at, homeAway),
        )
      : control.fields;
  if (unreadable(listed))
    return (
      <div data-setting={setting.id} className={SETTING}>
        <div className={HEAD}>
          <SettingLabel label={setting.label} from={listed.from} at={at} />
          {own ? (
            <End>
              <Press
                kind="ghost"
                icon="trash"
                onClick={() => void state.write(setting, { kind: "default" })}
              >
                Remove these rules
              </Press>
            </End>
          ) : null}
        </div>
        <p className="m-0 pb-1 text-meta text-muted">{UNREADABLE}</p>
        {own ? (
          <p className="m-0 pb-1 text-meta text-muted">
            {removedWords(listed.above, at)}
          </p>
        ) : null}
        <RowNote setting={setting} state={state} />
      </div>
    );
  return (
    <div data-setting={setting.id}>
      <ListRows
        actions={
          setting.id === SAFETY_RULES && at.marks === "home" ? (
            <ImportRules
              own={
                (listed.items ?? []).filter((item) =>
                  isHere(item.from, at.here),
                ).length
              }
              readHomeRules={
                at.facts.machines.length > 1 ? at.garden.readHomeRules : null
              }
              onImport={(value) => state.save(setting, value)}
            />
          ) : null
        }
        grows={!isAllowedApps}
        unread={(item) =>
          isAllowedApps && !readsAsAllowed(item) ? UNREAD_APP : null
        }
        label={setting.label}
        titledBy={control.titledBy}
        shows={control.shows}
        starts={control.starts}
        fields={fieldsOf(at.here)}
        fieldsOf={fieldsOf}
        offers={offersOf(at)}
        items={shownItems(listed, state.edits.get(setting.id), at.here)}
        isOwn={(from) => isHere(from, at.here)}
        words={(from) =>
          at.marks === "machine"
            ? uncountedOf(listed, from, at)
            : markOf(from, at)
        }
        write={(own) => void state.write(setting, ownEdit(own))}
        save={(own) => state.save(setting, own)}
        kept={keptAt}
      />
      {replaced === null ? null : (
        <p className="m-0 pb-1 text-meta text-muted">{replaced}</p>
      )}
      {adds === null ? null : (
        <p className="m-0 pb-1 text-meta text-muted">{adds}</p>
      )}
      <RowNote setting={setting} state={state} />
    </div>
  );
}

export function FallbackSetting({
  listed,
  state,
  at,
  picks,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly picks: MachinePicks;
}) {
  const { setting } = listed;
  const kept = (items: readonly ListItem[]): readonly KeptMap[] =>
    items.map((item) => ({
      value: item.value,
      keptAbove:
        isHere(item.from, at.here) || item.from.kind === "default"
          ? null
          : (sourceOf(item.from, at) ?? NOT_HEARD),
    }));
  const maps = kept(shownItems(listed, state.edits.get(setting.id), at.here));
  const was =
    at.drawn.kind === "held"
      ? kept(shownItems(listed, undefined, at.here))
      : null;
  return (
    <div data-setting={setting.id}>
      <FallbackMaps
        earlierOnly={
          state.listing.kind === "read" &&
          state.listing.listed.some((row) => row.setting.id === MODEL_DEFAULTS)
        }
        maps={maps}
        was={was}
        offers={{
          picks,
          machines: at.facts.machines,
          roles: at.facts.mapRoles,
          gardens: at.facts.gardens,
          known: at.facts.known,
        }}
        picker={at.calls.picker}
        measure={useScroll()}
        write={(own) => state.save(setting, own)}
      />
      <RowNote setting={setting} state={state} />
    </div>
  );
}

export function BannedModelsSetting({
  listed,
  state,
  at,
  picks,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly picks: MachinePicks;
}) {
  const { setting } = listed;
  const items: readonly KeptBan[] = shownItems(
    listed,
    state.edits.get(setting.id),
    at.here,
  ).map((item) => ({
    value: item.value,
    keptAbove:
      isHere(item.from, at.here) || item.from.kind === "default"
        ? null
        : (sourceOf(item.from, at) ?? NOT_HEARD),
  }));
  return (
    <div data-setting={setting.id}>
      <BannedModelsEditor
        items={items}
        picks={picks}
        readOnly={at.drawn.kind === "held"}
        write={(own) => state.save(setting, own)}
      />
      <RowNote setting={setting} state={state} />
    </div>
  );
}

export const programItems = (listing: Listing): readonly ListItem[] =>
  listing.kind === "read"
    ? (listing.listed.find((each) => each.setting.control.kind === "programs")
        ?.items ?? [])
    : [];

export const TENDS_OWN = "Tend";

export const tendFirst = <G extends { readonly name: string }>(
  groups: readonly G[],
): readonly G[] => [
  ...groups.filter((group) => group.name === TENDS_OWN),
  ...groups.filter((group) => group.name !== TENDS_OWN),
];
