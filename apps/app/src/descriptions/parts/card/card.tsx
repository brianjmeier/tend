import type { ReactNode, Ref } from "react";

import { cx } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";

import { Card } from "../../../../../../packages/kit/src/parts/card/card";
import { Title } from "../../../../../../packages/kit/src/parts/title/title";
import {
  drawn,
  Framed,
  useInColumn,
  useSizedBy,
  type Given,
  type SizedBy,
} from "../drawing";
import { Card as Selectable, useOneCardTitle } from "../../card";
import { PLACED_READING } from "../../region-kinds/frames";
import { useLive } from "../../live";
import {
  noteNameOf,
  noteOfStatement,
} from "../../../../../../packages/tend/src/describe";
import { NoteHere } from "../fact/fact";
import { Drawn } from "../../../transcript/markdown";
import type { WordsDrawn } from "../../../../../../packages/view/src/index";

const HOLDING_WIDE: Readonly<Record<SizedBy, string>> = {
  "what it holds": "has-[[data-wide]]:as-wide-as-its-drawings",
  "its room": "has-[[data-wide]]:w-full [&>*:has([data-wide])]:w-full",
};

export const useFace = (): string =>
  cx(
    "flex min-w-0 break-words",
    HOLDING_WIDE[useSizedBy()],
    "flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5 shadow-card *:max-w-full",
  );

const FACED_ALREADY =
  "flex w-full min-w-0 flex-col items-start gap-2 *:max-w-full";

export function CardFace({
  ref,
  stop,
  children,
}: {
  readonly ref?: Ref<HTMLElement>;
  readonly stop: boolean;
  readonly children: ReactNode;
}) {
  const face = useFace();
  const faced = useOneCardTitle() !== null;
  return (
    <article
      ref={ref}
      data-kit-card=""
      data-stop={stop ? "" : undefined}
      tabIndex={stop ? 0 : undefined}
      className={cx(
        "relative",
        faced ? FACED_ALREADY : face,
        stop ? cx(FOCUS_RING, "hover:border-line-strong") : "",
      )}
    >
      <Framed>{children}</Framed>
    </article>
  );
}

export function CardTitle({
  words,
  wordsDrawn,
  byline,
}: {
  readonly words: string;
  readonly wordsDrawn: WordsDrawn;
  readonly byline: string | null;
}) {
  return (
    <div
      data-card-title=""
      data-spans=""
      className="-mx-3.5 -mt-3.5 flex min-w-0 max-w-none! items-baseline gap-2 self-stretch border-b border-line px-3.5 py-2"
    >
      <h2 className="m-0 min-w-0 flex-1 break-words text-ui font-semibold text-ink">
        <Drawn text={words} drawn={wordsDrawn} />
      </h2>
      {byline === null ? null : (
        <p
          data-byline=""
          className="m-0 flex-none text-fact font-medium text-board-accent"
        >
          {byline}
        </p>
      )}
    </div>
  );
}

function Titled({
  children,
  held,
  kept,
}: {
  readonly children: readonly unknown[];
  readonly held: Given<typeof Card.props>["held"];
  readonly kept: Given<typeof Card.props>["kept"];
}) {
  const [first, ...rest] = children;
  const title =
    useInColumn() || first === undefined ? undefined : kept([first], Title)[0];
  if (title === undefined) return held(children);
  return (
    <>
      <CardTitle words={title.props.words} wordsDrawn="linked" byline={null} />
      {held(rest)}
    </>
  );
}

export const DrawnCard = drawn(Card, ({ props, held, kept }) => (
  <CardFace stop={false}>
    <Titled held={held} kept={kept}>
      {props.children}
    </Titled>
  </CardFace>
));

function Note({
  name,
  title,
  children,
}: {
  readonly name: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  const live = useLive();
  return (
    <Selectable
      tendy={live.here}
      about={{ kind: "part", name }}
      name={title}
      proposals={[]}
      erases={{ kind: "note", name }}
      as="article"
      look={cx(useFace(), PLACED_READING)}
      marks={{ "data-kit-card": "", "data-note": name }}
    >
      <Framed>{children}</Framed>
    </Selectable>
  );
}

export const DrawnNote = drawn(Card, ({ props, held, kept, statement }) => {
  if (statement === null)
    return (
      <CardFace stop={false}>
        <Titled held={held} kept={kept}>
          {props.children}
        </Titled>
      </CardFace>
    );
  const name = noteNameOf(statement);
  const note = noteOfStatement(statement);
  const drawn = (
    <Note
      name={name}
      title={kept(props.children, Title)[0]?.props.words ?? name}
    >
      <Titled held={held} kept={kept}>
        {props.children}
      </Titled>
    </Note>
  );
  return note === null ? (
    drawn
  ) : (
    <NoteHere.Provider value={note}>{drawn}</NoteHere.Provider>
  );
});
