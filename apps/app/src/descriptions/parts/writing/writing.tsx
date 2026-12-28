import { useEffect, useRef, useState } from "react";

import { Writing } from "../../../../../../packages/kit/src/parts/writing/writing";
import {
  isDraftState,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { cx } from "../../../kit/icons";
import { useOffered } from "../../../kit/offered";
import { FOCUS_RING } from "../../../kit/primitives";
import { useTimers } from "../../../kit/timers";
import { Markdown } from "../../../transcript/markdown";
import { gardenInView, tendyIn, useLive } from "../../live";
import { usePresses } from "../../presses";
import {
  editsLeft,
  sameWriting,
  TITLE_AT,
  withEdits,
  writingsOf,
  writingStatement,
  type Edits,
  type Written,
  type WritingCard,
} from "../../writing";
import { drawn } from "../drawing";

const TITLE = "text-pane-title font-semibold text-ink";

const WORDS = "text-ui text-ink";

const NAME = "m-0 text-meta font-semibold text-accent-text";

const SAVES_AFTER_MS = 600;

function Text({
  label,
  hint,
  value,
  look,
  onWrite,
  onLeave,
}: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly look: string;
  readonly onWrite: (value: string) => void;
  readonly onLeave: () => void;
}) {
  // The words lie under the box too, so it is always as tall as they are.
  const laid = cx(
    "col-start-1 row-start-1 m-0 min-w-0 whitespace-pre-wrap px-1.5 py-0.5 font-sans [overflow-wrap:anywhere] touch:text-touch",
    look,
  );
  return (
    <div className="-mx-1.5 grid min-w-0 grid-cols-[minmax(0,1fr)] touch:min-h-11">
      <span aria-hidden="true" className={cx(laid, "invisible")}>
        {`${value === "" ? hint : value} `}
      </span>
      <textarea
        rows={1}
        aria-label={label}
        placeholder={hint}
        value={value}
        className={cx(
          laid,
          "resize-none overflow-hidden rounded-press border-0 bg-transparent placeholder:text-muted",
          FOCUS_RING,
        )}
        onChange={(event) => onWrite(event.target.value)}
        onBlur={onLeave}
      />
    </div>
  );
}

function Writes({
  tendy,
  card,
}: {
  readonly tendy: TendyId;
  readonly card: WritingCard;
}) {
  const { ask } = usePresses();
  const timers = useTimers();
  // Only what this window typed is laid over the card, so what another writes beside it stays.
  const [edits, setEdits] = useState<Edits>(new Map());
  const [said, setSaid] = useState<string | null>(null);
  const unsaved = useRef(false);
  const timer = useRef<ReturnType<typeof timers.setTimeout> | null>(null);
  const words = withEdits(card.words, edits);
  const save = () => {
    if (timer.current !== null) timers.clearTimeout(timer.current);
    timer.current = null;
    if (!unsaved.current) return;
    unsaved.current = false;
    void ask({
      kind: "writeCard",
      tendy,
      name: card.name,
      title: card.title,
      statements: writingStatement(words),
    }).then((answer) => {
      const refused = answer.kind === "refused";
      if (refused) unsaved.current = true;
      setSaid(refused ? answer.why : null);
    });
  };
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => latest.current(), []);
  useEffect(() => {
    if (unsaved.current) return;
    const left = editsLeft(card.words, edits);
    if (left.size < edits.size) setEdits(left);
  }, [edits, card.words]);
  const write = (at: number, value: string) => {
    setEdits(new Map([...edits, [at, value]]));
    unsaved.current = true;
    if (timer.current !== null) timers.clearTimeout(timer.current);
    timer.current = timers.setTimeout(() => latest.current(), SAVES_AFTER_MS);
  };
  return (
    <div
      data-writing=""
      className="flex w-full min-w-0 flex-col gap-4 self-stretch"
    >
      <Text
        label="Title"
        hint={words.asks}
        value={words.title}
        look={TITLE}
        onWrite={(title) => write(TITLE_AT, title)}
        onLeave={save}
      />
      {words.texts.map(([name, hint, value], at) => (
        <section key={at} className="flex min-w-0 flex-col gap-1">
          <h4 className={NAME}>{name}</h4>
          <Text
            label={name}
            hint={hint}
            value={value}
            look={WORDS}
            onWrite={(now) => write(at, now)}
            onLeave={save}
          />
        </section>
      ))}
      {said === null ? null : (
        <p
          role="alert"
          className="m-0 text-meta text-red [overflow-wrap:anywhere]"
        >
          {said}
        </p>
      )}
    </div>
  );
}

function Read({ words }: { readonly words: Written }) {
  return (
    <div
      data-writing=""
      className="flex w-full min-w-0 flex-col gap-4 self-stretch"
    >
      <h3 className={cx("m-0 [overflow-wrap:anywhere]", TITLE)}>
        {words.title === "" ? words.asks : words.title}
      </h3>
      {words.texts.map(([name, , text], at) =>
        text.trim() === "" ? null : (
          <section key={at} className="flex min-w-0 flex-col gap-1">
            <h4 className={NAME}>{name}</h4>
            <Markdown text={text} drawnIn="card" />
          </section>
        ),
      )}
    </div>
  );
}

function Shown({ words }: { readonly words: Written }) {
  const live = useLive();
  const writes = useOffered().writeCards;
  const garden = gardenInView(live);
  const state = garden === null ? null : tendyIn(live.data, garden)?.state;
  // Two that read the same cannot be told apart, so neither is written until one is written elsewhere.
  const [card, ...more] =
    garden === null
      ? []
      : writingsOf(live.data, garden).filter((one) =>
          sameWriting(one.words, words),
        );
  return writes &&
    garden !== null &&
    card !== undefined &&
    more.length === 0 &&
    state != null &&
    isDraftState(state) ? (
    <Writes key={card.name} tendy={garden} card={card} />
  ) : (
    <Read words={words} />
  );
}

export const DrawnWriting = drawn(Writing, ({ props }) => (
  <Shown words={props} />
));
