import { useLayoutEffect, useState, type ReactNode } from "react";

import { placedIn } from "../../../../../../packages/kit/src/index";
import { More } from "../../../../../../packages/kit/src/parts/more/more";
import type { Glyph } from "../../../../../../packages/kit/src/parts/press/press";
import {
  isHelper,
  type Tendy as Planted,
  type TendyRowHead,
} from "../../../../../../packages/view/src/index";
import { menuGroups, MenuPress, type MenuItem } from "../../../kit/menu";
import { usePaneMore } from "../../../shell/pane-more";
import { usePresses } from "../../presses";
import { useRepositoryPress } from "../../region-kinds/repository-line";
import { useScroll, useSizeOf } from "../../../transcript/scroll";
import { faceIn } from "../../../../../../packages/view/src/calls";
import { Sprite } from "../../../face/sprite";
import {
  BehindSays,
  behindWords,
  heldBehind,
  isHeldShown,
  MoreSheet,
} from "../more/more";
import { Approvals } from "./approvals";
import { AnsweredHeld } from "../answered/answered";

import { Head } from "../../../../../../packages/kit/src/parts/head/head";
import { repositoryLineOf } from "../../../../../../packages/view/src/repository";
import { useMachineWords, useOffered } from "../../../kit/offered";
import { RoleChip } from "../../../kit/role-chip";
import {
  ancestorsIn,
  NOT_HERE,
  Reading,
  tendyIn,
  whoIn,
  type Live,
  NOTHING_BEHIND,
  type Behind,
} from "../../live";
import { cx, Icon } from "../../../kit/icons";
import { Steps } from "../path/path";
import { OutPress } from "../out/out";
import {
  gardenLineOf,
  tendyRowOf,
} from "../../../../../../packages/view/src/fill";
import { terminalOf, useTendyMenu } from "../../region-kinds/tendy-menu";
import { drawn, Nothing } from "../drawing";
import { HEAD_SPOT, NamePress } from "../../name-in-place";
import { GlyphPress, glyphPressClass } from "../../../kit/glyph-press";

type Opened = {
  readonly word: string;
  readonly glyph: Glyph;
  readonly inside: Behind;
  readonly held: ReactNode;
};

function MoreFor({
  row,
  name,
  home,
  opens,
  answered,
  overflow,
}: {
  readonly row: TendyRowHead | null;
  readonly name: string;
  readonly home: boolean;
  readonly opens: readonly Opened[];
  readonly answered: Opened;
  readonly overflow: readonly MenuItem[];
}) {
  const pane = usePaneMore();
  const tendyMenu = useTendyMenu(row, home, HEAD_SPOT);
  const claim = pane?.claim ?? null;
  useLayoutEffect(() => claim?.(), [claim]);
  const [open, setOpen] = useState<Opened | null>(null);
  const inside = opens.reduce(
    (sum, { inside }) => ({
      waits: sum.waits + inside.waits,
      failed: sum.failed + inside.failed,
    }),
    NOTHING_BEHIND,
  );
  const pageItems: readonly MenuItem[] = [
    ...opens.map((one): MenuItem => ({
      kind: "counted",
      label: one.word,
      icon: one.glyph,
      count: <BehindSays held={one.inside} />,
      onSelect: () => setOpen(one),
    })),
    {
      kind: "glyph",
      label: answered.word,
      icon: answered.glyph,
      onSelect: () => setOpen(answered),
    },
  ];
  const items = menuGroups(
    overflow,
    pageItems,
    ...tendyMenu.groups(),
    pane === null ? [] : pane.items,
  );
  const label = behindWords(`More for ${name}`, inside);
  return (
    <>
      <span title={label} className="flex flex-none">
        <MenuPress
          items={items}
          label={label}
          menuLabel={`More for ${name}`}
          describedBy={null}
          width={240}
          className={cx(glyphPressClass("row"), "w-auto min-w-6 gap-1 px-1")}
        >
          <Icon name="dots" size={14} />
          <BehindSays held={inside} />
        </MenuPress>
      </span>
      {open === null ? null : (
        <MoreSheet
          word={open.word}
          onClose={() => setOpen(null)}
          held={open.held}
        />
      )}
      {tendyMenu.held}
    </>
  );
}

const ANSWERED = "Answered";

const OUT = "Out";

const WHERE = "Where you are";

const OPEN_TERMINAL = "Open terminal";

const NARROW_PX = 560;

type Shown = { readonly press: ReactNode; readonly item: MenuItem };

type StripProps = {
  readonly live: Live;
  readonly tendy: Planted["id"];
  readonly row: TendyRowHead | null;
  readonly name: string;
  readonly home: boolean;
  readonly opens: readonly Opened[];
  readonly answered: Opened;
  readonly beside: ReactNode;
  readonly children: ReactNode;
};

function Strip({
  live,
  tendy,
  row,
  name,
  home,
  opens,
  answered,
  beside,
  children,
}: StripProps) {
  const ancestors = ancestorsIn(live) ?? [];
  const offered = useOffered();
  const [strip, setStrip] = useState<HTMLElement | null>(null);
  const width = useSizeOf(strip, useScroll().size).width;
  const narrow = width > 0 && width < NARROW_PX;
  const repository = useRepositoryPress(
    offered.readSettings ? repositoryLineOf(live.data, tendy) : null,
    usePresses(),
  );
  const opensTerminal = () => void live.act(terminalOf(tendy));
  const terminal = offered.openTerminals ? (
    <GlyphPress
      mark={null}
      glyph="terminal"
      words={OPEN_TERMINAL}
      keys={null}
      look="row"
      current={false}
      disabled={false}
      onPress={opensTerminal}
    />
  ) : null;
  const opensSettings = () =>
    void live.act({ kind: "settings", garden: tendy });
  const gear = `${name}'s settings`;
  const settings: Shown | null = offered.readSettings
    ? {
        press: (
          <GlyphPress
            mark={null}
            glyph="settings"
            words={gear}
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={opensSettings}
          />
        ),
        item: {
          kind: "glyph",
          label: gear,
          icon: "settings",
          onSelect: opensSettings,
        },
      }
    : null;
  const overflow = [repository, settings].flatMap((one) =>
    one === null ? [] : [one.item],
  );
  const more = (
    <MoreFor
      row={row}
      name={name}
      home={home}
      opens={opens}
      answered={answered}
      overflow={narrow ? overflow : []}
    />
  );
  const chip =
    repository === null ? null : (
      <span data-repository-line={tendy} className="contents">
        {narrow ? null : repository.press}
        {repository.held}
      </span>
    );
  return (
    <header
      ref={setStrip}
      data-garden-strip=""
      className={cx(
        "flex min-h-7 min-w-0 gap-x-2 gap-y-1",
        narrow ? "flex-col" : "flex-wrap items-center",
        "touch:grid touch:grid-cols-[minmax(0,1fr)_auto] touch:items-center tablet:gap-y-2 phone:-mb-3",
      )}
    >
      <div
        className={cx(
          "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
          !narrow && "contents",
          "touch:contents",
        )}
      >
        <span
          data-head-trail=""
          className="contents touch:col-start-1 touch:flex touch:min-w-0 touch:items-center touch:empty:hidden"
        >
          <OutPress ancestors={ancestors} word={OUT} live={live} />
          <Steps around={ancestors} name={WHERE} live={live} />
        </span>
        {children}
      </div>
      <div
        className={cx(
          "flex min-w-0 max-w-full flex-wrap items-center gap-2",
          !narrow && "ml-auto justify-end",
          "touch:contents",
        )}
      >
        <span className="contents touch:col-span-2 touch:flex touch:flex-wrap touch:items-center touch:gap-2 touch:empty:hidden phone:[&_[data-automations]]:ml-12">
          <Approvals key={live.here} live={live} />
          {beside}
        </span>
        <span
          data-head-cluster=""
          className={cx(
            "flex max-w-full items-center gap-1",
            narrow && "flex-wrap",
            "touch:col-start-2 touch:row-start-1 touch:self-center",
          )}
        >
          {chip}
          {narrow ? null : terminal}
          {narrow || settings === null ? null : settings.press}
          {more}
        </span>
      </div>
    </header>
  );
}

const isMore = (child: unknown): boolean => placedIn(child)?.part === More.name;

export const DrawnHead = drawn(Head, ({ props, held, kept }) => {
  const offered = useOffered();
  const wordsIn = useMachineWords();
  return (
    <Reading find={(live) => tendyIn(live.data, live.here)} missing={NOT_HERE}>
      {(tendy, live) => {
        const who = whoIn(live.data, tendy.id);
        const line = gardenLineOf(live.data, tendy);
        const isName = line.subject.kind === "tendy";
        const named = (shown: string) => (
          <NamePress
            tendy={tendy.id}
            name={tendy.name}
            spot={HEAD_SPOT}
            act={live.act}
          >
            {shown}
          </NamePress>
        );
        const row = tendyRowOf(live.data, live.now, tendy.id);
        const opens = kept(props.children, More)
          .filter((more) =>
            isHeldShown(live, offered, more.props.children, kept),
          )
          .map((more): Opened => ({
            word: more.props.word,
            glyph: more.props.glyph,
            inside: heldBehind(live, offered, more.props.children, kept),
            held: held(more.props.children) ?? <Nothing />,
          }));
        return (
          <Strip
            live={live}
            tendy={tendy.id}
            row={row}
            name={line.name}
            home={!isName}
            opens={opens}
            answered={{
              word: ANSWERED,
              glyph: "clock",
              inside: NOTHING_BEHIND,
              held: <AnsweredHeld live={live} tendy={tendy} />,
            }}
            beside={held(props.children.filter((child) => !isMore(child)))}
          >
            <div
              data-head-identity=""
              className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 touch:col-start-1 touch:grid touch:min-w-0 touch:grid-cols-[auto_minmax(0,1fr)] touch:items-center tablet:gap-x-3 touch:gap-y-0.5"
            >
              {who === null ? null : (
                <span
                  data-head-face=""
                  className="hidden touch:block touch:row-span-2 touch:keyboard:hidden"
                >
                  <Sprite
                    palette={who.palette}
                    size="mark"
                    pose={faceIn(live.data, tendy).pose}
                    ahead={null}
                  />
                </span>
              )}
              <h1
                aria-label={line.name}
                className="m-0 min-w-0 text-page-heading font-semibold tracking-tight text-ink [overflow-wrap:anywhere] tablet:text-garden-title touch:leading-tight keyboard:text-pane-title"
              >
                {isName && row?.snooze.kind !== "backyard"
                  ? named(line.name)
                  : line.name}
              </h1>
              <span className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted phone:gap-y-0 [overflow-wrap:anywhere]">
                {isName ? null : (
                  <span data-head-tendy="" className="contents">
                    {named(tendy.name)}
                  </span>
                )}
                {who === null || isHelper(tendy) ? null : (
                  <RoleChip role={who.role} palette={who.palette} />
                )}
                <span>{wordsIn(live.data)(tendy.machine)}</span>
              </span>
            </div>
          </Strip>
        );
      }}
    </Reading>
  );
});
