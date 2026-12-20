import { SaveCard } from "./save-review";
import type { ReactNode } from "react";

import { askerWords } from "../../../../packages/view/src/asks";
import type {
  Act,
  CallKind,
  CallOf,
  CallView,
  LookShows,
} from "../../../../packages/view/src/index";
import type { HeldDrawing } from "./answering";
import { AskCard, ShowPress } from "./ask-card";
import { ClearPress } from "./clear-all";
import { TroubleCard } from "./trouble-card";
import { Sprite } from "../face/sprite";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING, pressClass } from "../kit/primitives";
import { RoleChip } from "../kit/role-chip";
import { OutsideLink } from "../transcript/outside-link";
import { LiveText } from "../transcript/live-words";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { useWords } from "../transcript/words-context";

const FACT = "font-mono text-fact text-muted";

type Acting = (act: Act) => Promise<void> | void;

function CopyPath({ path }: { readonly path: string }) {
  const { copy } = useWords();
  return (
    <button
      type="button"
      title={`Copy ${path}`}
      className={pressClass("quiet")}
      onClick={() => void copy(path)}
    >
      <Icon name="copy" size={14} />
      Copy path
    </button>
  );
}

function Shows({
  shows,
  asker,
  onAct,
}: {
  readonly shows: LookShows;
  readonly asker: string;
  readonly onAct: Acting;
}) {
  if (shows.kind === "page")
    return <ShowPress shown={shows.page} asker={asker} onAct={onAct} />;
  if (shows.kind === "link")
    return (
      <OutsideLink href={shows.url} className={pressClass("quiet")}>
        <Icon name="external" size={14} />
        Open link
      </OutsideLink>
    );
  if (shows.kind === "file") return <CopyPath path={shows.path} />;
  return null;
}

function FileLine({ shows }: { readonly shows: LookShows }) {
  if (shows.kind !== "file") return null;
  return (
    <p className={cx(FACT, "m-0 mt-1 [overflow-wrap:anywhere]")}>
      {shows.path}
    </p>
  );
}

export function LookCard({ call: ask, onAct, opens }: CardProps<"look">) {
  const { shows } = ask.wants;
  const who = ask.who;
  return (
    <article
      data-look={ask.key}
      data-stop=""
      data-need=""
      tabIndex={0}
      aria-label={`${askerWords(who.name, "look")}: ${ask.title}`}
      className={cx(
        "grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 touch:grid-cols-[minmax(0,1fr)] touch:[&>[data-sprite]]:hidden",
        shows.kind === "save"
          ? "rounded-card border border-line bg-card p-3.5"
          : "rounded-press py-3 first:pt-1 last:pb-1",
        FOCUS_RING,
      )}
    >
      <Sprite palette={who.palette} size="mini" pose="attentive" ahead={null} />
      <div className="min-w-0">
        <div className="flex min-h-[18px] min-w-0 flex-wrap items-center gap-x-2 text-meta text-muted">
          <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
            {who.name}
          </span>
          <RoleChip role={who.role} palette={who.palette} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {who.garden}
          </span>
          <span className={cx(FACT, "flex-none")}>{ask.at}</span>
        </div>
        <p
          className={cx(
            "m-0 mt-1 font-semibold text-ink [overflow-wrap:anywhere]",
            shows.kind === "save" ? "text-row-title" : "text-ui",
          )}
        >
          {shows.kind === "save" ? (
            ask.title
          ) : (
            <LiveText
              garden={null}
              text={ask.title}
              keyPrefix="title"
              tendies={NO_TENDY_REFS}
            />
          )}
        </p>
        {ask.why === null || shows.kind === "save" ? null : (
          <p
            data-look-why=""
            className="m-0 mt-1 max-w-[72ch] whitespace-pre-wrap text-ui text-muted [overflow-wrap:anywhere]"
          >
            <LiveText
              garden={null}
              text={ask.why}
              keyPrefix="why"
              tendies={NO_TENDY_REFS}
            />
          </p>
        )}
        <FileLine shows={shows} />
        <div
          className={cx(
            "mt-2 flex flex-wrap items-center gap-1.5",
            shows.kind !== "save" && "border-t border-line pt-2",
          )}
        >
          {shows.kind === "save" ? (
            <SaveCard
              key={ask.ask + "-" + ask.version}
              request={{ ask: ask.ask, version: ask.version }}
            />
          ) : (
            <>
              <Shows shows={shows} asker={who.name} onAct={onAct} />
              <ClearPress
                clear={ask.clear}
                run={() => void onAct(ask.clear.act)}
                disabled={false}
              />
            </>
          )}
          {opens ? (
            <button
              type="button"
              aria-label={`Open ${who.name}`}
              className={cx(pressClass("ghost"), "ml-auto")}
              onClick={() => void onAct(ask.open)}
            >
              <Icon name="external" size={14} />
              Open
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export type CardProps<K extends CallKind> = {
  readonly call: CallOf<K>;
  readonly onAct: Acting;
  readonly opens: boolean;
  readonly rows: HeldDrawing | null;
};

const Asked = <K extends "answer" | "secret" | "signIn">({
  call,
  onAct,
  opens,
  rows,
}: CardProps<K>) => (
  <AskCard ask={call} onAct={onAct} opens={opens} rows={rows} />
);

const CALL_CARDS: {
  readonly [K in CallKind]: (props: CardProps<K>) => ReactNode;
} = {
  answer: Asked,
  secret: Asked,
  signIn: Asked,
  look: LookCard,
  trouble: ({ call }) => <TroubleCard trouble={call} />,
};

export function CallCard(
  props: Omit<CardProps<CallKind>, "call"> & { readonly call: CallView },
) {
  const Card = CALL_CARDS[props.call.wants.kind] as (props: {
    readonly call: CallView;
    readonly onAct: Acting;
    readonly opens: boolean;
    readonly rows: HeldDrawing | null;
  }) => ReactNode;
  return <Card {...props} />;
}
