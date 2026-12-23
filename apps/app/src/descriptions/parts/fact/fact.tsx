import { createContext, useContext } from "react";

import { Fact } from "../../../../../../packages/kit/src/parts/fact/fact";
import { Cited } from "../../../../../../packages/kit/src/parts/cited/cited";
import { askOfFact } from "../../../../../../packages/kit/src/index";
import {
  changedWords,
  failingWords,
  NO_NOTE_FACTS,
  type NoteFacts,
  type NoteObserved,
} from "../../../../../../packages/protocol/src/index";
import { Linked, Markdown as Shown } from "../../../transcript/markdown";
import { askStandingIn } from "../../asked-about";
import { tendyIn, useLive, type Live } from "../../live";
import { BadgeChip } from "../badge/badge";
import { drawn, useDrawnIn } from "../drawing";

export const NoteHere = createContext<string | null>(null);

const useNotes = (): NoteFacts => {
  const live = useLive();
  return tendyIn(live.data, live.here)?.notes ?? NO_NOTE_FACTS;
};

const valueOf = (observed: NoteObserved | null): string | null =>
  observed !== null && (observed.kind === "now" || observed.kind === "kept")
    ? observed.value
    : null;

const ageOf = (observed: NoteObserved | null): string | null => {
  if (observed === null || observed.kind === "pending") return "Not read yet";
  if (observed.kind === "unavailable") return `Unavailable: ${observed.why}`;
  if (observed.kind === "failed")
    return `No value: ${failingWords(observed.since, observed.why)}`;
  if (observed.kind === "now") return null;
  return `${observed.at === null ? "Last value kept" : `Last read ${observed.at}`}; ${failingWords(observed.since, observed.why)}`;
};

const askObservedIn = (
  live: Live,
  ask: string | null,
  observed: NoteObserved | null,
): NoteObserved | null =>
  ask === null || observed?.kind === "unavailable"
    ? observed
    : { kind: "now", value: askStandingIn(live, ask).words, at: null };

function FactShown({
  id,
  label,
  ask,
}: {
  readonly id: string;
  readonly label: string;
  readonly ask: string | null;
}) {
  const live = useLive();
  const observed = askObservedIn(
    live,
    ask,
    tendyIn(live.data, live.here)?.notes.facts.find((one) => one.id === id)
      ?.observed ?? null,
  );
  const value = valueOf(observed);
  const age = ageOf(observed);
  return (
    <div
      role="group"
      aria-label={label}
      data-fact={id}
      className="flex min-w-0 flex-col gap-0.5 rounded-card border border-line bg-card px-4 py-3.5"
    >
      <p className="m-0 text-meta font-semibold text-muted">{label}</p>
      {value === null ? null : (
        <p className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
          <Linked text={value} />
        </p>
      )}
      {age === null ? null : (
        <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
          <Linked text={age} />
        </p>
      )}
    </div>
  );
}

function CitedShown({
  id,
  facts,
  text,
}: {
  readonly id: string;
  readonly facts: readonly string[];
  readonly text: string;
}) {
  const notes = useNotes();
  const drawnIn = useDrawnIn();
  const note = useContext(NoteHere);
  const cited =
    notes.cited.find((one) => one.id === id && one.note === note)?.cited ??
    null;
  const labels = facts.map(
    (fact) => notes.facts.find((one) => one.id === fact)?.label ?? fact,
  );
  return (
    <div
      role="group"
      aria-label={`Written against ${labels.join(", ")}`}
      data-cited={id}
      className="flex min-w-0 flex-col gap-1.5"
    >
      {cited?.kind === "stale" ? (
        <BadgeChip
          words={`May be stale · ${cited.changed.map(changedWords).join("; ")}`}
          tone="warn"
        />
      ) : null}
      {cited?.kind === "gone" ? (
        <BadgeChip
          words={`Not checked · ${cited.gone.join(", ")} ${cited.gone.length === 1 ? "is" : "are"} no longer on this board`}
          tone="warn"
        />
      ) : null}
      {cited?.kind === "unverified" ? (
        <BadgeChip
          words={`Not checked against ${cited.unread.join(", ")}`}
          tone="plain"
        />
      ) : null}
      <Shown text={text} drawnIn={drawnIn} />
    </div>
  );
}

export const DrawnFact = drawn(Fact, ({ props }) => (
  <FactShown
    id={props.id}
    label={props.label}
    ask={askOfFact(props.source, props.params)}
  />
));

export const DrawnCited = drawn(Cited, ({ props }) => (
  <CitedShown id={props.id} facts={props.facts} text={props.text} />
));
