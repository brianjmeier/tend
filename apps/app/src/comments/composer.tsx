import { useContext, useEffect, useRef, useState } from "react";

import {
  commentPlace,
  type CommentAbout,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { Icon } from "../kit/icons";
import { COMMENT_FIELD, Press } from "../kit/primitives";
import { focusKept } from "../kit/use-overlay-focus";
import { heldIn, sendsAbout, type Draft } from "./book";
import { BoxedContext, useCommenting, useFramed } from "./context";
import { BoardCommentsContext } from "./context";
import { useNamedCard } from "./naming";
import { NumberChip, NumbersContext } from "./numbered";
import { CommentInput, SendComments, ThreadAction } from "./input";
import { Tip } from "../kit/tip";
import { glyphPressClass } from "../kit/glyph-press";

export const counted = (count: number, one: string): string =>
  count === 1 ? `1 ${one}` : `${count} ${one}s`;

export type UnsentAt = {
  readonly key: string;
  readonly tendy: TendyId;
  readonly about: CommentAbout;
  readonly number: number | null;
};

export function Composer({
  heading,
  spot,
  editing,
  unsent,
  onCommit,
  onClose,
}: {
  readonly heading: string;
  readonly spot: string;
  readonly editing: Draft | null;
  readonly unsent: UnsentAt;
  readonly onCommit: (body: string) => void;
  readonly onClose: () => void;
}) {
  const { drafting } = useCommenting();
  const board = useContext(BoardCommentsContext);
  const edits = board?.edits;
  const edited = editing?.id ?? null;
  useEffect(
    () => (edited === null || edits === undefined ? undefined : edits(edited)),
    [edited, edits],
  );
  const numbers = useContext(NumbersContext);
  const number =
    unsent.number ??
    (editing === null
      ? numbers.size + 1
      : (numbers.get(editing.id) ?? numbers.size + 1));
  const frame = useFramed(
    "rounded-card border border-line-strong bg-card px-3 py-2",
  );
  const [words, setWords] = useState(
    editing === null
      ? (drafting.book.unsent.get(unsent.key)?.words ?? "")
      : editing.body,
  );
  const latest = useRef({ words, left: false });
  latest.current.words = words;
  const reword = drafting.reword;
  useEffect(
    () => () => {
      const last = latest.current;
      if (
        editing !== null &&
        !last.left &&
        last.words.trim() !== "" &&
        last.words !== editing.body
      )
        reword(editing.id, last.words);
    },
    [],
  );
  const keep = (typed: string): void => {
    if (editing === null)
      drafting.keepUnsent(unsent.key, {
        tendy: unsent.tendy,
        about: unsent.about,
        words: typed,
      });
  };
  const commit = (): void => {
    if (words.trim() === "") return;
    latest.current.left = true;
    keep("");
    onCommit(words);
  };
  const close = (): void => {
    if (words.trim() !== "" && (editing === null || editing.body !== words))
      return commit();
    latest.current.left = true;
    keep("");
    onClose();
  };
  return (
    <div data-composer={spot} className={`flex flex-col gap-2 ${frame}`}>
      <div data-composer-head="" className="flex items-start gap-2">
        <NumberChip number={number} state="draft" />
        <p className="m-0 min-w-0 flex-1 text-meta text-muted [overflow-wrap:anywhere]">
          {heading}
        </p>
        {editing === null ? null : (
          <ThreadAction
            name="Delete draft"
            glyph="trash"
            busy={false}
            onPress={() => {
              drafting.remove(editing.id);
              onClose();
            }}
          />
        )}
        <Tip detail={null} text="Close" keys="Esc">
          <button
            type="button"
            aria-label="Close"
            className={glyphPressClass("action")}
            onClick={close}
          >
            <Icon name="x" size={16} />
          </button>
        </Tip>
      </div>
      <CommentInput
        name={editing === null ? "Add comment" : "Save"}
        glyph={editing === null ? "plus" : "check"}
        busy={false}
        disabled={words.trim() === ""}
        onPress={commit}
      >
        <textarea
          ref={focusKept}
          aria-label="Comment"
          placeholder="Leave a comment…"
          rows={1}
          value={words}
          className={COMMENT_FIELD}
          onChange={(event) => {
            setWords(event.target.value);
            keep(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
        />
      </CommentInput>
      <span data-composer-foot="" className="text-meta text-muted">
        Draft · not sent
      </span>
    </div>
  );
}

export function DraftShown(shown: {
  readonly draft: Draft;
  readonly onEdit: () => void;
}) {
  const board = useContext(BoardCommentsContext);
  const boxed = useContext(BoxedContext);
  if (boxed && board?.inPanel === shown.draft.id) return null;
  return <DraftWhole {...shown} />;
}

function DraftWhole({
  draft,
  onEdit,
}: {
  readonly draft: Draft;
  readonly onEdit: () => void;
}) {
  const { drafting, whoOf, naming } = useCommenting();
  const namedCard = useNamedCard();
  const frame = useFramed("rounded-card border border-line bg-paper px-3 py-2");
  return (
    <div data-draft={draft.id} className={`flex flex-col gap-1 ${frame}`}>
      <p
        data-draft-words=""
        className="m-0 whitespace-pre-wrap break-words text-ui text-ink"
      >
        {draft.body}
      </p>
      <p data-draft-place="" className="m-0 break-words text-meta text-muted">
        {commentPlace(draft.about, namedCard(naming(draft.tendy), draft.tendy))}
      </p>
      <div
        data-draft-state=""
        className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-meta"
      >
        <span className="font-medium text-amber">{`Not sent · to ${whoOf({ kind: "tendy", tendy: draft.tendy })}`}</span>
        <span className="ml-auto flex items-center gap-1">
          <ThreadAction
            name="Edit"
            glyph="pencil"
            busy={false}
            onPress={onEdit}
          />
          <ThreadAction
            name="Delete"
            glyph="trash"
            busy={false}
            onPress={() => drafting.remove(draft.id)}
          />
        </span>
      </div>
    </div>
  );
}

const waitWords = (count: number): string =>
  count === 1 ? "1 comment waits" : `${count} comments wait`;

function Waits({ words }: { readonly words: string }) {
  return (
    <span
      role="status"
      className="flex min-w-0 items-center gap-[6px] text-muted"
    >
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {words}
    </span>
  );
}

export const holdsSendLine = (
  drafts: readonly Draft[],
  tendy: TendyId,
  holds: (about: CommentAbout) => boolean,
): boolean => {
  const last = drafts.filter((draft) => draft.tendy === tendy).at(-1);
  return last !== undefined && holds(last.about);
};

export function SendTrouble({ tendy }: { readonly tendy: TendyId }) {
  const { drafting, waiting: calls } = useCommenting();
  const mine = drafting.book.drafts.filter((draft) => draft.tendy === tendy);
  const sends = [...drafting.book.sends].filter(
    ([, one]) => one.tendy === tendy,
  );
  const held = heldIn(drafting.book);
  const free = mine.filter((draft) => !held.has(draft.id)).length;
  const refusedAt = sends.find(([, one]) => one.kind === "refused");
  const waitsAt = sends.find(([, one]) => one.kind === "waits");
  const earlier = sendsAbout(calls, tendy).find(
    (call) => call.refused === null,
  );
  const blocked =
    earlier !== undefined && sends.length === 0 && mine.length > 0;
  if (refusedAt === undefined && waitsAt === undefined && !blocked) return null;
  return (
    <div
      data-send-trouble=""
      className="pointer-events-auto flex flex-none flex-wrap items-center gap-2 rounded-press border border-line bg-paper py-1 pr-1 pl-3 text-meta floating-quiet shadow-card"
    >
      {blocked ? (
        <Waits
          words={`Earlier comments wait for the link to ${earlier.machine}.`}
        />
      ) : null}
      {waitsAt === undefined ? null : (
        <Waits
          words={
            free === 0
              ? `${waitWords(mine.length)} for the link to ${waitsAt[1].kind === "waits" ? waitsAt[1].machine : ""}.`
              : `Earlier comments wait for the link to ${waitsAt[1].kind === "waits" ? waitsAt[1].machine : ""}.`
          }
        />
      )}
      {refusedAt === undefined ? null : (
        <>
          <span role="alert" className="min-w-0 flex-1 text-red">
            {refusedAt[1].kind === "refused" ? refusedAt[1].why : ""}
          </span>
          <Press
            kind="quiet"
            icon="retry"
            onClick={() => drafting.retry(refusedAt[0])}
          >
            Try again
          </Press>
        </>
      )}
    </div>
  );
}
export function SendLine({ tendy }: { readonly tendy: TendyId }) {
  const { drafting, waiting: calls } = useCommenting();
  const mine = drafting.book.drafts.filter((draft) => draft.tendy === tendy);
  const waiting = mine.length;
  const sends = [...drafting.book.sends].filter(
    ([, one]) => one.tendy === tendy,
  );
  if (waiting === 0 && sends.length === 0) return null;
  const held = heldIn(drafting.book);
  const free = mine.filter((draft) => !held.has(draft.id)).length;
  const refusedAt = sends.find(([, one]) => one.kind === "refused");
  const waitsAt = sends.find(([, one]) => one.kind === "waits");
  const sending = refusedAt?.[1] ?? waitsAt?.[1] ?? sends[0]?.[1];
  const earlier = sendsAbout(calls, tendy).find(
    (call) => call.refused === null,
  );
  if (sending?.kind === "waits" && free === 0)
    return (
      <div
        data-send-line=""
        className="mb-2 flex flex-none flex-wrap items-center gap-2 rounded-press bg-surface py-1 pl-3 pr-1 text-meta"
      >
        <Waits
          words={`${waitWords(waiting)} for the link to ${sending.machine}.`}
        />
      </div>
    );
  const going = sends.some(([, one]) => one.kind === "going");
  const blocked = earlier !== undefined && sends.length === 0;
  return (
    <div
      data-send-line=""
      className="mb-2 flex flex-none flex-wrap items-center gap-2 rounded-press border border-line bg-paper py-1 pl-3 pr-1 text-meta floating-quiet shadow-card"
    >
      <span className="font-medium text-amber">
        {counted(waiting, "comment")} to send
      </span>
      {blocked ? (
        <Waits
          words={`Earlier comments wait for the link to ${earlier.machine}.`}
        />
      ) : null}
      {sending?.kind === "waits" ? (
        <Waits
          words={`Earlier comments wait for the link to ${sending.machine}.`}
        />
      ) : null}
      {sending?.kind === "refused" ? (
        <span role="alert" className="min-w-0 text-red">
          {sending.why}
        </span>
      ) : null}
      <span className="flex-1" />
      {refusedAt === undefined ? null : (
        <Press
          kind="quiet"
          icon="retry"
          onClick={() => drafting.retry(refusedAt[0])}
        >
          Try again
        </Press>
      )}
      {(free === 0 && !going) || blocked ? null : (
        <SendComments
          name="Send"
          tip={null}
          compact={false}
          busy={going}
          disabled={false}
          onPress={() => drafting.send(tendy)}
        />
      )}
    </div>
  );
}
