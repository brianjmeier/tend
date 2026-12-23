import { useContext, useState, type ReactNode } from "react";

import {
  aboutOnWords,
  onWords,
  type Hand,
  type Thread,
  type ThreadId,
} from "../../../../packages/protocol/src/index";
import {
  isAboutKept,
  isWaiting,
  procedureWords,
  waitsWords,
} from "../../../../packages/view/src/waiting";
import { cx, Icon } from "../kit/icons";
import { COMMENT_FIELD, pressClass, Press } from "../kit/primitives";
import { usePresses } from "../descriptions/presses";
import { Linked, Markdown } from "../transcript/markdown";
import { instantWords } from "../transcript/turn-time";
import {
  BoxedContext,
  TitledContext,
  useCommenting,
  useFramed,
  type Commenting,
} from "./context";
import { BoardCommentsContext } from "./context";
import { replySpot } from "./book";
import { CommentInput, ThreadAction } from "./input";

type Attempt =
  | { readonly kind: "resolve"; readonly resolved: boolean }
  | { readonly kind: "delete" };

type Trying =
  | { readonly kind: "idle" }
  | { readonly kind: "going"; readonly attempt: Attempt }
  | {
      readonly kind: "refused";
      readonly attempt: Attempt;
      readonly why: string;
    };

const IDLE: Trying = { kind: "idle" };

type Tried = {
  readonly trying: Trying;
  readonly run: (attempt: Attempt) => void;
  readonly retry: () => void;
  readonly going: boolean;
};

const useAttempt = (thread: ThreadId): Tried => {
  const { ask } = usePresses();
  const [trying, setTrying] = useState<Trying>(IDLE);
  const askedFor = (attempt: Attempt) => {
    if (attempt.kind === "resolve")
      return ask({
        kind: "resolveComment",
        thread,
        resolved: attempt.resolved,
      });
    return ask({ kind: "deleteComment", thread });
  };
  const run = (attempt: Attempt): void => {
    setTrying({ kind: "going", attempt });
    const answer = askedFor(attempt);
    void answer.then((answered) => {
      if (answered.kind === "refused")
        return setTrying({ kind: "refused", attempt, why: answered.why });
      setTrying(IDLE);
    });
  };
  const retry = (): void => {
    if (trying.kind === "refused") run(trying.attempt);
  };
  return { trying, run, retry, going: trying.kind === "going" };
};

export const timeOf = (commenting: Commenting, at: string): string =>
  instantWords(Date.parse(at), commenting.now, commenting.viewer);

export const whoSaid = (commenting: Commenting, hand: Hand): string =>
  hand.kind === "person" ? "You" : commenting.whoOf(hand);

function Said({
  hand,
  at,
  body,
  actions,
}: {
  readonly hand: Hand;
  readonly at: string;
  readonly body: string;
  readonly actions: ReactNode;
}) {
  const commenting = useCommenting();
  const who = whoSaid(commenting, hand);
  return (
    <div
      data-said-by={who}
      className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere] [&+[data-said-by]]:border-t [&+[data-said-by]]:border-line [&+[data-said-by]]:pt-3"
    >
      <div className="flex flex-wrap items-center gap-x-2 text-meta">
        <span
          className={cx(
            "font-semibold",
            hand.kind === "tendy" ? "text-accent-text" : "text-ink",
          )}
        >
          {who}
        </span>
        <span className="text-muted">{timeOf(commenting, at)}</span>
        {actions}
      </div>
      {hand.kind === "tendy" ? (
        <div
          data-said-words=""
          className="[&>div]:text-ui [&_p]:my-0 [&_p+p]:mt-1.5"
        >
          <Markdown text={body} drawnIn="row" />
        </div>
      ) : (
        <p
          data-said-words=""
          className="m-0 whitespace-pre-wrap text-ui text-ink [overflow-wrap:anywhere]"
        >
          <Linked text={body} />
        </p>
      )}
    </div>
  );
}

function Refused({ tried }: { readonly tried: Tried }) {
  const { trying } = tried;
  return trying.kind === "refused" ? (
    <Retry why={trying.why} retry={tried.retry} />
  ) : null;
}

function Retry({
  why,
  retry,
}: {
  readonly why: string;
  readonly retry: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span role="alert" className="min-w-0 text-meta text-red">
        {why}
      </span>
      <Press kind="quiet" icon="retry" onClick={retry}>
        Try again
      </Press>
    </div>
  );
}

function ThreadWaits({ thread }: { readonly thread: Thread }) {
  const commenting = useCommenting();
  const to = commenting.whoOf({ kind: "tendy", tendy: thread.tendy });
  const calls = commenting.waiting.filter(
    (call) =>
      isWaiting(call) &&
      (call.procedure === "comments.reply" ||
        call.procedure === "comments.resolve" ||
        call.procedure === "comments.delete") &&
      isAboutKept(call, "thread", thread.id),
  );
  return calls.map((call) => (
    <p
      key={call.id}
      role="status"
      className="m-0 flex items-center gap-[6px] text-meta text-muted"
    >
      <span className="text-faint">
        <Icon name="clock" size={14} />
      </span>
      {waitsWords(procedureWords(call.procedure, to), call.machine)}.
    </p>
  ));
}

const DELETE_WORDS = "Delete this comment";

export const onLine = (thread: Thread): string => {
  if (thread.about.kind === "board") return `On ${aboutOnWords(thread.about)}`;
  if (thread.about.kind === "page" || thread.about.on.kind !== "page")
    return `On ${onWords(thread.about.on)}`;
  return thread.about.kind === "part"
    ? `On ${thread.about.name}`
    : "On the card as a whole";
};

export function ThreadShown(shown: {
  readonly thread: Thread;
  readonly named: string | null;
  readonly headed: boolean;
  readonly changed: string | null;
}) {
  const board = useContext(BoardCommentsContext);
  const boxed = useContext(BoxedContext);
  const titled = useContext(TitledContext);
  if (boxed && board?.inPanel === shown.thread.id) return null;
  return (
    <ThreadWhole
      {...shown}
      headed={shown.headed && titled !== shown.thread.id}
    />
  );
}

function ThreadWhole({
  thread,
  named,
  headed,
  changed,
}: {
  readonly thread: Thread;
  readonly named: string | null;
  readonly headed: boolean;
  readonly changed: string | null;
}) {
  const commenting = useCommenting();
  const { ask } = usePresses();
  const unsent = replySpot(thread.id);
  const reply = commenting.drafting.book.unsent.get(unsent)?.words ?? "";
  const typed = (words: string): void => {
    commenting.drafting.keepUnsent(unsent, {
      tendy: thread.tendy,
      about: thread.about,
      words,
    });
  };
  const replying = commenting.drafting.replies.get(thread.id);
  const resolving = useAttempt(thread.id);
  const deleting = useAttempt(thread.id);
  const resolved = thread.resolved !== null;
  const actions = (
    <span
      data-thread-actions=""
      className="-my-1.5 -mr-1.5 ml-auto inline-flex items-center gap-0.5"
    >
      <ThreadAction
        name={resolved ? "Reopen" : "Resolve"}
        glyph={resolved ? "undo" : "check"}
        busy={resolving.going}
        onPress={() => resolving.run({ kind: "resolve", resolved: !resolved })}
      />
      <ThreadAction
        name={DELETE_WORDS}
        glyph="trash"
        busy={deleting.going}
        onPress={() => deleting.run({ kind: "delete" })}
      />
    </span>
  );
  const frame = useFramed("rounded-card border border-line bg-card px-3 py-2");
  const sendReply = (): void => commenting.drafting.reply(thread.id, ask);
  return (
    <article
      data-thread={thread.id}
      data-resolved-thread={thread.resolved === null ? undefined : thread.id}
      aria-label={named ?? onLine(thread)}
      className={`flex min-w-0 flex-col gap-3 select-text [overflow-wrap:anywhere] ${frame}`}
    >
      {headed ? (
        <p className="m-0 text-meta text-muted">{named ?? onLine(thread)}</p>
      ) : null}
      {changed === null ? null : (
        <p className="m-0 text-meta text-amber">{changed}</p>
      )}
      <Said
        hand={thread.from}
        at={thread.at}
        body={thread.body}
        actions={actions}
      />
      {thread.replies.map((one, index) => (
        <Said
          key={index}
          hand={one.from}
          at={one.at}
          body={one.body}
          actions={null}
        />
      ))}
      {thread.resolved === null ? (
        <div data-reply-actions="" className="flex min-w-0 scroll-my-2">
          <CommentInput
            name="Reply"
            glyph="up"
            busy={replying?.kind === "going"}
            disabled={reply.trim() === ""}
            onPress={sendReply}
          >
            <textarea
              aria-label="Reply"
              placeholder="Reply…"
              rows={1}
              value={reply}
              className={COMMENT_FIELD}
              onChange={(event) => typed(event.target.value)}
            />
          </CommentInput>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 border-t border-line pt-2 text-meta font-medium text-accent-text">
          <Icon name="check" size={15} />
          {`Resolved by ${commenting.whoOf(thread.resolved.by)} at ${timeOf(commenting, thread.resolved.at)}`}
        </div>
      )}
      <ThreadWaits thread={thread} />
      {replying?.kind === "refused" && replying.body === reply ? (
        <Retry why={replying.why} retry={sendReply} />
      ) : null}
      <Refused tried={resolving} />
      <Refused tried={deleting} />
    </article>
  );
}

export function ResolvedFold({
  threads,
  lineOf,
}: {
  readonly threads: readonly Thread[];
  readonly lineOf: (thread: Thread) => string;
}) {
  const [open, setOpen] = useState(false);
  if (threads.length === 0) return null;
  return (
    <div data-resolved-fold="" className="flex-none">
      <button
        type="button"
        aria-expanded={open}
        className={cx(pressClass("ghost"), "-ml-2")}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "chevron_d" : "chevron_r"} size={14} />
        Resolved
        <span className="font-mono text-fact text-faint">{threads.length}</span>
      </button>
      {open ? (
        <div className="mb-2 flex flex-col gap-2">
          {threads.map((thread) => (
            <ThreadShown
              key={thread.id}
              thread={thread}
              named={lineOf(thread)}
              headed={true}
              changed={null}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
