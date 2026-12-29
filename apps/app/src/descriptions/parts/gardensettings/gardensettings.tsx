import { Fragment, useId, useState, type ReactNode } from "react";

import {
  GardenSettings,
  type GARDEN_SHOWS,
} from "../../../../../../packages/kit/src/parts/gardensettings/gardensettings";
import {
  plainOf,
  type JobId,
  type ListedSetting,
  type SettingId,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { HOME_NAME } from "../../../../../../packages/view/src/index";
import { GlyphPress } from "../../../kit/glyph-press";
import { cx } from "../../../kit/icons";
import { EmptyState } from "../../../kit/primitives";
import { asWords, tendFirst, TENDS_OWN } from "../../../settings/declared";
import { groupsOf, isHere } from "../../../settings/edits";
import { isSafetys } from "../../../settings/safetys";
import {
  CardDivider,
  Eyebrow,
  Group,
  GROUP,
  GROUPS,
  SettingsCard,
} from "../../../settings/group";
import { nameIn } from "../../../../../../packages/view/src/waiting";
import { useLive } from "../../live";
import { Card } from "../../card";
import { CardTitle, useFace } from "../card/card";
import { PLACED_READING } from "../../region-kinds/frames";
import {
  KEPT_UNDER_SECRETS,
  useGardenSettings,
} from "../../../settings/readers";
import type { GardenRowAt, RowAt } from "../../../settings/row-at";
import { only, type DeclaredState } from "../../../settings/use-declared";
import {
  FindingContext,
  foundIn,
  useFinding,
  useFindingScope,
  useFoundHere,
} from "../../../settings/finding";
import { shortNamed } from "../../../settings/setting-names";
import { ExplainedSetting, WhatTheyDo } from "../../../settings/what-they-do";
import { drawn } from "../drawing";
import { useHomeShown, type HomeShown } from "../settings/opened";
import {
  ByKind,
  PlainRow,
  routesPicks,
  standsApart,
} from "../settingrow/by-kind";
import {
  FromLive,
  gardenNamed,
  Refused,
  useRouted,
  type SettingsAt,
} from "../settingrow/settingrow";

export type Shows = (typeof GARDEN_SHOWS)[number];

export type RowOf = (listed: ListedSetting) => ReactNode;

export type Unlisted =
  | { readonly kind: "said here" }
  | {
      readonly kind: "home's";
      readonly shown: HomeShown;
      readonly empty: ReactNode;
    };

export const SAID_HERE: Unlisted = { kind: "said here" };

export function ReadAgainRefused({
  name,
  why,
}: {
  readonly name: string;
  readonly why: string | null;
}) {
  return why === null ? null : (
    <p role="status" className="m-0 break-words text-meta text-muted">
      {`${name}'s settings could not be read again, so these are as last read: ${why}`}
    </p>
  );
}

export function ReadingHome({ name }: { readonly name: string }) {
  return (
    <EmptyState icon="settings">{`Reading ${name}'s settings.`}</EmptyState>
  );
}

function Listed({
  settings,
  name,
  unlisted,
  children,
}: {
  readonly settings: DeclaredState;
  readonly name: string;
  readonly unlisted: Unlisted;
  readonly children: (listed: readonly ListedSetting[]) => ReactNode;
}) {
  const { listing } = settings;
  const finding = useFinding();
  const found =
    finding === "" || listing.kind !== "read"
      ? []
      : foundIn(finding, listing.listed);
  useFoundHere(listing.kind === "reading" ? "reading" : found.length);
  const searching = finding !== "";
  if (searching && (listing.kind !== "read" || !listing.listed.length))
    return null;
  const onThePage =
    unlisted.kind === "home's" && unlisted.shown === "by the page";
  if (listing.kind === "reading")
    return onThePage ? null : <ReadingHome name={name} />;
  if (listing.kind === "refused")
    return onThePage ? null : <Refused why={listing.why} />;
  const again =
    onThePage || searching ? null : (
      <ReadAgainRefused name={name} why={settings.again} />
    );
  if (listing.listed.length === 0)
    return unlisted.kind === "home's" ? (
      unlisted.empty
    ) : (
      <EmptyState icon="settings">{`Nothing declares a setting for ${name}.`}</EmptyState>
    );
  return (
    <>
      {again}
      {children(searching ? found : listing.listed)}
    </>
  );
}

type Divided = "by toolkit" | "plain";

type Frame = "card" | "bare";

function GroupedRows({
  listed,
  row,
  divided,
  frame,
}: {
  readonly listed: readonly ListedSetting[];
  readonly row: RowOf;
  readonly divided: Divided;
  readonly frame: Frame;
}) {
  const groups = tendFirst(groupsOf(listed.filter((one) => !standsApart(one))));
  const named = divided === "by toolkit" && groups.length > 1;
  const sections = groups.map((group) => {
    const title = named && group.name !== TENDS_OWN;
    const rows = group.listed.map((listed) => (
      <Fragment key={listed.setting.id}>{row(listed)}</Fragment>
    ));
    if (frame === "card" && named)
      return (
        <section
          key={group.name}
          aria-label={group.name}
          data-setting-group={group.name}
          className={GROUP}
        >
          {title ? (
            <h4
              data-card-divider=""
              className="m-0 break-words text-row-title font-semibold text-muted"
            >
              {group.name}
            </h4>
          ) : null}
          <SettingsCard>{rows}</SettingsCard>
        </section>
      );
    return (
      <section
        key={group.name}
        aria-label={group.name}
        data-setting-group={group.name}
      >
        {title ? <CardDivider name={group.name} /> : null}
        {rows}
      </section>
    );
  });
  if (frame === "bare")
    return (
      <div className="flex min-w-0 flex-col [&>section:last-child>*:last-child]:border-b-0">
        {sections}
      </div>
    );
  return named ? sections : <SettingsCard>{sections}</SettingsCard>;
}

export function SettingRows({
  settings,
  name,
  row,
  divided,
  unlisted,
}: {
  readonly settings: DeclaredState;
  readonly name: string;
  readonly row: RowOf;
  readonly divided: Divided;
  readonly unlisted: Unlisted;
}) {
  return (
    <Listed settings={settings} name={name} unlisted={unlisted}>
      {(listed) => (
        <>
          {tendFirst(groupsOf(listed)).map((group) => (
            <Fragment key={group.name}>
              {divided === "by toolkit" && group.name !== TENDS_OWN ? (
                <CardDivider name={group.name} />
              ) : null}
              {group.listed.map((one) => (
                <ExplainedSetting key={one.setting.id} one={one}>
                  {row(shortNamed(one))}
                </ExplainedSetting>
              ))}
            </Fragment>
          ))}
          <WhatTheyDo items={listed} />
        </>
      )}
    </Listed>
  );
}

function SettingGroups({
  settings,
  name,
  row,
  divided,
  frame,
  unlisted,
}: {
  readonly settings: DeclaredState;
  readonly name: string;
  readonly row: RowOf;
  readonly divided: Divided;
  readonly frame: Frame;
  readonly unlisted: Unlisted;
}) {
  // The model defaults group owns unfinished choices. Filtering only hides
  // it, while changes to the actual listing still remove the editor.
  const { listing } = settings;
  const apart =
    listing.kind === "read" ? listing.listed.filter(standsApart) : [];
  return (
    <Listed settings={settings} name={name} unlisted={unlisted}>
      {(listed) => (
        <div hidden={listed.length === 0} className={GROUPS}>
          {listed.some((one) => !standsApart(one)) ? (
            <GroupedRows
              listed={listed}
              row={row}
              divided={divided}
              frame={frame}
            />
          ) : null}
          {apart.map((one) => (
            <Group
              key={one.setting.id}
              hidden={!listed.includes(one)}
              level="h4"
              name={one.setting.label}
              note={null}
            >
              {row(one)}
            </Group>
          ))}
        </div>
      )}
    </Listed>
  );
}

export const plainIn =
  (settings: DeclaredState, at: RowAt): RowOf =>
  (listed) => (
    <PlainRow
      listed={listed}
      control={plainOf(listed.setting.control)}
      state={settings}
      at={at}
    />
  );

export type Under = {
  readonly setting: SettingId;
  readonly row: ReactNode;
};

function GardenGroups({
  settings,
  at,
  divided,
  frame,
  unlisted,
  under,
}: {
  readonly settings: DeclaredState;
  readonly at: GardenRowAt;
  readonly divided: Divided;
  readonly frame: Frame;
  readonly unlisted: Unlisted;
  readonly under: Under | null;
}) {
  const picks = useRouted(
    settings,
    at,
    settings.listing.kind === "read" &&
      settings.listing.listed.some(routesPicks),
  );
  return (
    <SettingGroups
      settings={settings}
      name={at.name}
      row={(listed) => (
        <>
          <ByKind listed={listed} state={settings} at={at} picks={picks} />
          {listed.setting.id === under?.setting ? under.row : null}
        </>
      )}
      divided={divided}
      frame={frame}
      unlisted={unlisted}
    />
  );
}

type Held =
  | { readonly kind: "own"; readonly ids: ReadonlySet<SettingId> }
  | { readonly kind: "all" };

const isSecret = (listed: ListedSetting): boolean =>
  listed.setting.control.kind === "secret";

const unheardWords = (
  listed: readonly ListedSetting[],
  at: RowAt,
): string | null => {
  const far = listed.find((one) => one.from.kind === "unheard")?.from;
  return far === undefined || far.kind !== "unheard"
    ? null
    : `${at.nameOf(far.at)} is on a machine not heard from, so these are the defaults until it answers.`;
};

const passedWords = (
  listed: readonly ListedSetting[],
  at: RowAt,
): string | null => {
  const passed = listed.filter((one) => one.passes !== null);
  const [first] = passed;
  if (first === undefined || first.passes === null) return null;
  const what = (): string => {
    if (passed.length === 1) return `${first.setting.label} here is`;
    return passed.every(isSafetys)
      ? "what Safety allows here is"
      : "the critical settings here are";
  };
  return `${at.nameOf(first.passes)} runs on a linked machine, so ${what()} not decided there.`;
};

const landingWords = (
  listed: readonly ListedSetting[],
  at: GardenRowAt,
  home: boolean,
): string | null =>
  !home &&
  listed.some(
    (one) => one.setting.id.startsWith("pr.") && isHere(one.from, at.here),
  )
    ? "Tendies inside this garden, and what you press on its board, follow these pull request settings. This garden's own Tendy, and Build and land here, follow the garden above."
    : null;

export const EVERY_GARDEN_STARTS = "every garden starts from these";

const noteOf = (home: boolean, rest: number): string | null => {
  if (home) return EVERY_GARDEN_STARTS;
  return rest === 0 ? null : `${rest} more ${asWords(HOME_NAME)}`;
};

const restWords = (home: boolean, rest: number): string => {
  const others = rest === 1 ? "The other one is" : `The other ${rest} are`;
  return home
    ? `${others} as Tend starts ${rest === 1 ? "it" : "them"}.`
    : `${others} as ${HOME_NAME} has ${rest === 1 ? "it" : "them"}.`;
};

export type Face =
  { readonly kind: "page" } | { readonly kind: "board"; readonly by: string };

export const PAGE: Face = { kind: "page" };

type Shown = {
  readonly name: string;
  readonly home: boolean;
  readonly own: boolean;
  readonly rest: number;
  readonly said: readonly string[];
  readonly more: ReactNode;
  readonly rows: ReactNode;
};

function Said({ lines }: { readonly lines: readonly string[] }) {
  return lines.map((words) => (
    <p
      key={words}
      role="status"
      className="m-0 break-words text-meta text-muted"
    >
      {words}
    </p>
  ));
}

function OnPage({
  garden,
  shown,
}: {
  readonly garden: TendyId;
  readonly shown: Shown;
}) {
  const heading = useId();
  const scope = useFindingScope();
  return (
    <div data-garden-settings={garden} hidden={scope.hidden} className={GROUP}>
      <Eyebrow
        level="h3"
        id={heading}
        name={shown.name}
        note={noteOf(shown.home, shown.rest)}
        press={shown.more}
      />
      <Said lines={shown.said} />
      <FindingContext.Provider value={scope.within}>
        {shown.rows}
      </FindingContext.Provider>
    </div>
  );
}

function OnBoard({
  garden,
  shown,
  by,
}: {
  readonly garden: TendyId;
  readonly shown: Shown;
  readonly by: string;
}) {
  const live = useLive();
  const name = `${shown.name}'s settings`;
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name }}
      name={name}
      proposals={[]}
      erases={null}
      as="article"
      look={cx(useFace(), PLACED_READING)}
      marks={{ "data-kit-card": "", "data-garden-settings": garden }}
    >
      <CardTitle
        words={`${shown.name}: ${shown.own ? "what's set here" : "every setting"}`}
        wordsDrawn="linked"
        byline={`drawn by ${by}`}
      />
      <Said lines={shown.said} />
      {shown.rows === null ? null : (
        <div className="w-full min-w-0">{shown.rows}</div>
      )}
      {shown.rest === 0 ? null : (
        <div className="flex w-full min-w-0 items-center gap-2">
          <p
            data-settings-rest=""
            className="m-0 min-w-0 flex-1 break-words text-meta text-muted"
          >
            {restWords(shown.home, shown.rest)}
          </p>
          {shown.more}
        </div>
      )}
    </Card>
  );
}

function GardenIn({
  at,
  garden,
  shows,
  face,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly shows: Shows;
  readonly face: Face;
}) {
  const named = at.places.atOf(garden);
  const rowAt = at.places.rowAtOf(garden);
  const settings = only(
    useGardenSettings(at.readers, named, at.moved, KEPT_UNDER_SECRETS),
    (listed) => !isSecret(listed),
  );
  const [held, setHeld] = useState<Held>(
    shows === "all" ? { kind: "all" } : { kind: "own", ids: new Set() },
  );
  const listed =
    settings.listing.kind === "read" ? settings.listing.listed : [];
  const fresh =
    held.kind === "own"
      ? listed.filter(
          (one) =>
            isHere(one.from, rowAt.here) && !held.ids.has(one.setting.id),
        )
      : [];
  if (held.kind === "own" && fresh.length > 0)
    setHeld({
      kind: "own",
      ids: new Set([...held.ids, ...fresh.map((one) => one.setting.id)]),
    });
  const own = only(
    settings,
    (one) =>
      held.kind === "all" ||
      held.ids.has(one.setting.id) ||
      isHere(one.from, rowAt.here),
  );
  const count = own.listing.kind === "read" ? own.listing.listed.length : 0;
  const rest = listed.length - count;
  const shown: Shown = {
    name: named.name,
    home: named.home,
    own: held.kind === "own",
    rest,
    said: [
      unheardWords(listed, rowAt),
      passedWords(listed, rowAt),
      landingWords(listed, rowAt, named.home),
    ].filter((words) => words !== null),
    more:
      rest === 0 ? null : (
        <GlyphPress
          glyph="chevron_d"
          words={`Show the ${rest} more ${asWords(HOME_NAME)}`}
          keys={null}
          look="row"
          current={false}
          disabled={false}
          onPress={() => setHeld({ kind: "all" })}
        />
      ),
    rows:
      held.kind === "own" &&
      settings.listing.kind === "read" &&
      count === 0 ? null : (
        <GardenGroups
          settings={held.kind === "all" ? settings : own}
          at={rowAt}
          divided={held.kind === "all" ? "by toolkit" : "plain"}
          frame={face.kind === "page" ? "card" : "bare"}
          unlisted={SAID_HERE}
          under={null}
        />
      ),
  };
  return face.kind === "page" ? (
    <OnPage garden={garden} shown={shown} />
  ) : (
    <OnBoard garden={garden} shown={shown} by={face.by} />
  );
}

export const setsAnything = (
  settings: DeclaredState,
  at: GardenRowAt,
): boolean =>
  settings.listing.kind === "read" &&
  settings.listing.listed.some(
    (one) => !isSecret(one) && isHere(one.from, at.here),
  );

export function GardenIfSet({
  at,
  garden,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
}) {
  const settings = useGardenSettings(
    at.readers,
    at.places.atOf(garden),
    at.moved,
    KEPT_UNDER_SECRETS,
  );
  const [listed, setListed] = useState(false);
  if (!listed && setsAnything(settings, at.places.rowAtOf(garden)))
    setListed(true);
  useFoundHere(!listed && settings.listing.kind === "reading" ? "reading" : 0);
  return listed ? (
    <GardenIn at={at} garden={garden} shows="set here" face={PAGE} />
  ) : null;
}

export function GardenSettingsAt({
  at,
  garden,
  shows,
  face,
}: {
  readonly at: SettingsAt;
  readonly garden: string;
  readonly shows: Shows;
  readonly face: Face;
}) {
  const named = gardenNamed(at.places, garden);
  return named.kind === "refused" ? (
    <Refused why={named.why} />
  ) : (
    <GardenIn
      key={`${named.garden} ${shows}`}
      at={at}
      garden={named.garden}
      shows={shows}
      face={face}
    />
  );
}

export function JobRows({
  at,
  job,
  empty,
  under,
}: {
  readonly at: SettingsAt;
  readonly job: JobId;
  readonly empty: ReactNode;
  readonly under: Under | null;
}) {
  const home = at.places.atOf(at.facts.home);
  const shown = useHomeShown();
  const settings = only(
    useGardenSettings(at.readers, home, at.moved, KEPT_UNDER_SECRETS),
    (listed) => !isSecret(listed) && listed.job.id === job,
  );
  return (
    <GardenGroups
      settings={settings}
      at={at.places.rowAtOf(home.id)}
      divided="by toolkit"
      frame="card"
      unlisted={{ kind: "home's", shown, empty }}
      under={under}
    />
  );
}

function DrawnBy({
  garden,
  shows,
}: {
  readonly garden: string;
  readonly shows: Shows;
}) {
  const live = useLive();
  const face: Face = { kind: "board", by: nameIn(live.data, live.here) };
  return (
    <FromLive>
      {(at) => (
        <GardenSettingsAt at={at} garden={garden} shows={shows} face={face} />
      )}
    </FromLive>
  );
}

export const DrawnGardenSettings = drawn(GardenSettings, ({ props }) => (
  <DrawnBy garden={props.garden} shows={props.shows} />
));
