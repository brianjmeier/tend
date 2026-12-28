import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  WORD_BODY_LIMIT,
  type FoundWord,
  type RowTone,
  type TendyId,
  type WordButton,
  type WordCard,
  type WordOpened,
} from "../../../../packages/protocol/src/index";
import type { Ask } from "../descriptions/acts";
import { GlyphPress } from "../kit/glyph-press";
import { cx, Icon } from "../kit/icons";
import { PressMenu } from "../kit/menu";
import { Breakable, FOCUS_RING, labelledPress } from "../kit/primitives";
import { NO_TENDY_REFS } from "./tendy-refs";
import { useWords, WordsContext } from "./words-context";
import { OutsideLink } from "./outside-link";
import { openedWord } from "./opened-words";
import { WAITS } from "../kit/waits";

export type WordAccess = { readonly garden: TendyId | null; readonly ask: Ask };
type Props = {
  readonly access: WordAccess | null;
  readonly found: FoundWord;
  readonly draw: (card: string) => ReactNode;
  readonly onRefresh: () => void;
};

const STATUS: Readonly<Record<RowTone, string>> = {
  plain: "text-ink",
  ok: "text-green",
  warn: "text-amber",
  waits: WAITS.marked,
};

function Actions({
  actions,
  choose,
}: {
  readonly actions: readonly WordButton[];
  readonly choose: (action: WordButton) => void;
}) {
  const [first, ...rest] = actions;
  if (!first) return null;
  const direct = rest.length > 1 ? [first] : actions;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {direct.map((action) => (
        <button
          key={action.id}
          type="button"
          className={labelledPress("quiet")}
          onClick={() => choose(action)}
        >
          <Icon name={action.prompt ? "comment" : "swap"} size={14} />
          {action.label}
        </button>
      ))}
      {rest.length > 1 && (
        <PressMenu
          kind="quiet"
          label="More actions"
          menuLabel="More actions"
          word="More actions"
          glyph={<Icon name="chevron_d" size={14} />}
          width={226}
          items={rest.map((action) => ({
            kind: "glyph",
            label: action.label,
            icon: action.prompt ? "comment" : "arrow_ur",
            onSelect: () => choose(action),
          }))}
        />
      )}
    </div>
  );
}

type Linked = {
  readonly url: string;
  readonly reference: string;
  readonly provider: string | null;
};

function Reference({ url, reference, provider }: Linked) {
  const { copy, notice } = useWords();
  const where = provider ? `Open in ${provider}` : "Open in the browser";
  return (
    <>
      <OutsideLink
        href={url}
        className={cx(
          "mr-auto inline-flex min-h-8 min-w-0 items-center rounded-press font-mono text-meta font-medium text-accent-text hover:underline touch:min-h-11",
          FOCUS_RING,
        )}
      >
        <span
          className="min-w-0 text-balance wrap-anywhere [&>svg]:ml-1 [&>svg]:inline-block [&>svg]:align-[-2px]"
          title={where}
        >
          {reference}
          <Icon name="external" size={13} />
        </span>
        <span className="sr-only">{where}</span>
      </OutsideLink>
      <GlyphPress
        mark={null}
        glyph="copy"
        words="Copy link"
        look="square"
        current={false}
        keys={null}
        disabled={false}
        onPress={() => {
          void copy(url).then(
            () => notice({ words: "Link copied", tone: "info" }),
            () => notice({ words: "Could not copy the link", tone: "error" }),
          );
        }}
      />
    </>
  );
}

function Details({
  detail,
  draw,
}: {
  readonly detail: WordCard;
  readonly draw: Props["draw"];
}) {
  return (
    <div className="min-w-0 px-4 pb-4 wrap-anywhere">
      <h2 className="m-0 text-balance text-page-heading font-semibold leading-snug tracking-tight text-ink">
        {detail.title}
      </h2>
      {detail.subtitle && (
        <div className="mt-1.5 whitespace-pre-line text-pretty text-meta text-muted">
          <Breakable text={detail.subtitle} />
        </div>
      )}
      {(detail.status.words || detail.card) && (
        <div className="mt-3 flex min-w-0 flex-col gap-0.5 border-t border-line pt-3 [&_h3]:text-ui [&_h3]:font-semibold [&_p]:text-pretty [&_p]:text-meta [&_p]:text-muted [&_section]:gap-0.5">
          {detail.status.words && (
            <h3 className={cx("m-0", STATUS[detail.status.tone])}>
              {detail.status.words}
            </h3>
          )}
          {detail.card && draw(detail.card)}
        </div>
      )}
    </div>
  );
}

function ConnectedPanel({
  found,
  draw,
  ask,
  garden,
  onRefresh,
}: Props & { readonly ask: Ask; readonly garden: TendyId }) {
  const words = useWords();
  const said = found.said;
  const opened = useMemo(
    () => openedWord(ask, garden, said),
    [ask, garden, said],
  );
  const [read, setRead] = useState<WordOpened | null>(opened.kept);
  const [checking, check] = useState(true);
  const [version, reread] = useState(0);
  const [selected, select] = useState<WordButton | null>(null);
  const [body, write] = useState("");
  const [sending, send] = useState(false);
  const [result, show] = useState<{ error: boolean; words: string } | null>(
    null,
  );
  const busy = useRef(false);
  const refreshed = useRef(onRefresh);
  refreshed.current = onRefresh;
  useEffect(() => {
    let active = true;
    void (version === 0 ? opened.open() : opened.reread()).then((next) => {
      if (!active) return;
      check(false);
      if (next.kind === "failed" && opened.kept() !== null)
        return show({ error: true, words: next.why });
      setRead(next);
      if (next.kind === "card" || next.kind === "plain") refreshed.current();
    });
    return () => {
      active = false;
    };
  }, [opened, version]);

  const refresh = () => {
    check(true);
    reread((n) => n + 1);
  };
  const choose = (action: WordButton | null) => {
    show(null);
    select(action);
    write("");
  };
  const submit = async () => {
    if (!selected || busy.current) return;
    const text = selected.prompt === null ? null : body.trim();
    if (text === "") return;
    busy.current = true;
    send(true);
    show(null);
    try {
      const outcome = await ask({
        kind: "pressWord",
        garden,
        said,
        id: selected.id,
        body: text,
      });
      if (outcome.kind === "refused")
        return show({ error: true, words: outcome.words });
      choose(null);
      show({
        error: false,
        words:
          outcome.kind === "waits"
            ? outcome.waitsFor
            : text === null
              ? "Updated"
              : "Comment posted",
      });
      refresh();
    } catch {
      show({
        error: true,
        words: "No confirmation arrived. Refresh before trying again.",
      });
    } finally {
      busy.current = false;
      send(false);
    }
  };
  const detail = read?.kind === "card" ? read.detail : null;
  const link: Linked | null = detail
    ? detail
    : found.url === null
      ? null
      : { url: found.url, reference: said, provider: null };
  return (
    <div
      data-word-card=""
      className="flex max-h-[var(--available-height)] min-w-0 flex-col text-left text-ui text-ink"
    >
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <div className="flex min-w-0 items-center gap-1 pb-1.5 pl-4 pr-2.5 pt-2.5 touch:py-1">
          {link ? (
            <Reference {...link} />
          ) : (
            <span className="min-w-0 flex-1 font-mono text-meta text-muted wrap-anywhere">
              {said}
            </span>
          )}
          <GlyphPress
            mark={null}
            glyph="retry"
            words="Refresh"
            look="square"
            disabled={checking || !!selected}
            current={false}
            keys={null}
            onPress={() => {
              show(null);
              refresh();
            }}
          />
        </div>
        {!read && (
          <div className="px-4 pb-4 text-meta text-muted" role="status">
            Loading…
          </div>
        )}
        {read?.kind === "original" && (
          <div className="px-4 pb-4">{draw(found.card)}</div>
        )}
        {read?.kind === "plain" && (
          <div role="status" className="px-4 pb-4 text-muted">
            No matching item was found.
          </div>
        )}
        {read?.kind === "failed" && (
          <div
            role="alert"
            className="px-4 pb-4 text-meta text-red wrap-anywhere"
          >
            {read.why}
          </div>
        )}
        {detail && (
          <WordsContext.Provider value={{ ...words, tendies: NO_TENDY_REFS }}>
            <Details detail={detail} draw={draw} />
          </WordsContext.Provider>
        )}
      </div>
      {(result || (detail && detail.actions.length > 0)) && (
        <div
          role="group"
          aria-label="Actions"
          className="flex max-h-[calc(var(--available-height)*0.8)] flex-none flex-col gap-2 overflow-y-auto overscroll-contain border-t border-line bg-paper px-4 py-2.5 touch:px-3"
        >
          {result && (
            <div
              role={result.error ? "alert" : "status"}
              className={cx(
                "text-meta wrap-anywhere",
                result.error ? "text-red" : "text-green",
              )}
            >
              {result.words}
            </div>
          )}
          {selected ? (
            <div className="flex w-full min-w-0 flex-col gap-2">
              <p className="m-0 font-medium [overflow-wrap:anywhere]">
                {selected.confirm}
              </p>
              {selected.prompt !== null && (
                <textarea
                  autoFocus
                  rows={3}
                  disabled={sending}
                  aria-label={selected.prompt}
                  maxLength={WORD_BODY_LIMIT}
                  placeholder={selected.prompt}
                  className={cx(
                    "min-w-0 resize-y rounded-press border border-line bg-surface p-2 text-ui text-ink",
                    FOCUS_RING,
                  )}
                  value={body}
                  onChange={(event) => write(event.currentTarget.value)}
                />
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => choose(null)}
                  className={labelledPress("ghost")}
                >
                  <Icon name="x" size={14} />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    sending || (selected.prompt !== null && body.trim() === "")
                  }
                  onClick={() => void submit()}
                  className={labelledPress("primary")}
                >
                  <Icon name={selected.prompt ? "send" : "check"} size={14} />
                  {sending
                    ? "Sending…"
                    : selected.prompt
                      ? "Post comment"
                      : selected.label}
                </button>
              </div>
            </div>
          ) : (
            detail && <Actions actions={detail.actions} choose={choose} />
          )}
        </div>
      )}
    </div>
  );
}

export function WordPanel(props: Props) {
  const access = props.access;
  if (!access?.garden)
    return <div className="p-3">{props.draw(props.found.card)}</div>;
  return (
    <ConnectedPanel
      key={JSON.stringify([access.garden, props.found.said])}
      {...props}
      garden={access.garden}
      ask={access.ask}
    />
  );
}
