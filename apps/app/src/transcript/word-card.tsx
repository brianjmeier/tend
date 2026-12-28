import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  WORD_BODY_LIMIT,
  type FoundWord,
  type RowTone,
  type TendyId,
  type WordButton,
  type WordCard,
} from "../../../../packages/protocol/src/index";
import type { Ask } from "../descriptions/acts";
import { GlyphPress } from "../kit/glyph-press";
import { cx, Icon } from "../kit/icons";
import { PressMenu } from "../kit/menu";
import { Breakable, FOCUS_RING, labelledPress } from "../kit/primitives";
import { NOTICE_LOOK, noticeRole, type Notice } from "../kit/refusal";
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
  const { read, checking, error } = useSyncExternalStore(
    opened.listen,
    opened.snapshot,
  );
  const detail = read?.kind === "card" ? read.detail : null;
  const actions =
    detail?.actions.filter((action) => !opened.pressing(detail.url, action)) ??
    [];
  const [choice, select] = useState<string | null>(null);
  const selected = actions.find((action) => action.id === choice);
  const body = detail && selected ? opened.draft(detail.url, selected) : "";
  const [feedback, show] = useState<Notice | null>(null);
  const current = useRef<typeof opened | null>(null);
  const refreshed = useRef(onRefresh);
  refreshed.current = onRefresh;
  const refresh = useCallback(async () => {
    const next = await opened.open();
    if (
      current.current === opened &&
      (next.kind === "card" || next.kind === "plain")
    )
      refreshed.current();
  }, [opened]);
  useEffect(() => {
    current.current = opened;
    void refresh();
    return () => {
      current.current = null;
    };
  }, [opened, refresh]);

  const choose = (action: WordButton | null) => {
    show(null);
    select(action?.id ?? null);
  };
  const submit = async () => {
    if (!selected || !detail) return;
    const text = selected.prompt === null ? null : body.trim();
    if (text === "") return;
    choose(null);
    const outcome = await opened.press(detail.url, selected, text);
    if (!outcome) return;
    if (outcome.kind !== "refused") onRefresh();
    if (outcome.kind === "ran") return;
    const message =
      outcome.kind === "waits"
        ? `Waits for ${outcome.waitsFor}`
        : outcome.words;
    const notice: Notice = {
      tone: outcome.kind === "waits" ? "info" : "error",
      words: `${detail.reference} · ${selected.label}: ${message}`,
    };
    if (current.current !== opened) return words.notice(notice);
    show(notice);
    if (outcome.kind === "refused" && text !== null)
      select((next) => next ?? selected.id);
  };
  const result: Notice | null =
    feedback ?? (error ? { tone: "error", words: error } : null);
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
            glyph="retry"
            words="Refresh"
            look="square"
            disabled={checking}
            current={false}
            keys={null}
            onPress={() => {
              show(null);
              void refresh();
            }}
          />
        </div>
        {!read && !error && (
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
        {detail && (
          <WordsContext.Provider value={{ ...words, tendies: NO_TENDY_REFS }}>
            <Details detail={detail} draw={draw} />
          </WordsContext.Provider>
        )}
      </div>
      {(result || selected || actions.length > 0) && (
        <div
          role="group"
          aria-label="Actions"
          className="flex max-h-[calc(var(--available-height)*0.8)] flex-none flex-col gap-2 overflow-y-auto overscroll-contain border-t border-line bg-paper px-4 py-2.5 touch:px-3"
        >
          {result && (
            <div
              role={noticeRole(result.tone)}
              className={cx(
                "text-meta wrap-anywhere",
                NOTICE_LOOK[result.tone],
              )}
            >
              {result.words}
            </div>
          )}
          {selected && detail ? (
            <div className="flex w-full min-w-0 flex-col gap-2">
              <p className="m-0 whitespace-pre-line font-medium [overflow-wrap:anywhere]">
                {selected.confirm}
              </p>
              {selected.prompt !== null && (
                <textarea
                  autoFocus
                  rows={3}
                  aria-label={selected.prompt}
                  maxLength={WORD_BODY_LIMIT}
                  placeholder={selected.prompt}
                  className={cx(
                    "min-w-0 resize-y rounded-press border border-line bg-surface p-2 text-ui text-ink",
                    FOCUS_RING,
                  )}
                  value={body}
                  onChange={(event) =>
                    opened.write(
                      detail.url,
                      selected,
                      event.currentTarget.value,
                    )
                  }
                />
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (selected.prompt !== null)
                      opened.write(detail.url, selected, "");
                    choose(null);
                  }}
                  className={labelledPress("ghost")}
                >
                  <Icon name="x" size={14} />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selected.prompt !== null && body.trim() === ""}
                  onClick={() => void submit()}
                  className={labelledPress("primary")}
                >
                  <Icon name={selected.prompt ? "send" : "check"} size={14} />
                  {selected.prompt ? "Post comment" : selected.label}
                </button>
              </div>
            </div>
          ) : (
            <Actions actions={actions} choose={choose} />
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
