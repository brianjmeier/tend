import { useState } from "react";

import {
  Plots,
  PLOTS_AS,
} from "../../../../../../packages/kit/src/parts/plots/plots";
import {
  isListed,
  NEW_TENDY,
  type Tendy,
} from "../../../../../../packages/view/src/index";
import { cx, type IconName } from "../../../kit/icons";
import { useOffered, usePhoneApp } from "../../../kit/offered";
import { Press } from "../../../kit/primitives";
import { Segmented } from "../../../kit/segmented";
import { Reading, type Live } from "../../live";
import { drawn } from "../drawing";
import { grownOf, Grows, type Grown } from "../plot/plot";
import { QuestionsFirst } from "./questions";

type As = (typeof PLOTS_AS)[number];

const WORDS = {
  show: "Show gardens as",
  cards: "Cards",
  rows: "Rows",
  none: "Nothing grows here yet.",
  away: "The garden in view is not here.",
} as const;

const GLYPHS: Readonly<Record<As, IconName>> = { cards: "grid", rows: "list" };

const PLOT_OPTIONS = PLOTS_AS.map((value) => ({
  value,
  label: WORDS[value],
  touchIcon: GLYPHS[value],
}));

export const growingIn = (live: Live, garden: string): readonly Tendy[] =>
  live.data.tendies.filter(
    (tendy) => tendy.parent === garden && isListed(tendy),
  );

function Planted({
  name,
  starts,
  live,
}: {
  readonly name: string;
  readonly starts: As;
  readonly live: Live;
}) {
  const grown = growingIn(live, live.here).flatMap(
    (tendy) => grownOf(live, tendy.id) ?? [],
  );
  const roster = (
    <Roster name={name} starts={starts} live={live} grown={grown} />
  );
  if (!usePhoneApp()) return roster;
  return <QuestionsFirst live={live} grown={grown} roster={roster} />;
}

function Roster({
  name,
  starts,
  live,
  grown,
}: {
  readonly name: string;
  readonly starts: As;
  readonly live: Live;
  readonly grown: readonly Grown[];
}) {
  const [as, setAs] = useState<As>(starts);
  const offered = useOffered();
  return (
    <section
      aria-label={name}
      className="@container/plots flex min-w-0 flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="m-0 text-pane-title font-semibold text-ink">{name}</h3>
          <span data-plots-count="" className="font-mono text-meta text-muted">
            {grown.length}
          </span>
        </div>
        {grown.length > 0 ? (
          <Segmented
            label={WORDS.show}
            value={as}
            options={PLOT_OPTIONS}
            onChange={setAs}
          />
        ) : null}
      </div>
      {grown.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-card p-4">
          <p className="m-0 text-meta text-muted">{WORDS.none}</p>
          {offered.startTendies ? (
            <Press
              kind="quiet"
              icon="plus"
              onClick={() =>
                void live.act({ kind: "spawn", parent: live.here })
              }
            >
              {NEW_TENDY}
            </Press>
          ) : (
            <p className="m-0 text-meta text-muted">
              Tell this garden’s Tendy what you’d like to start.
            </p>
          )}
        </div>
      ) : (
        <div
          data-plots={as}
          className={cx(
            "grid min-w-0 gap-3",
            as === "cards"
              ? "grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))] items-start"
              : "",
          )}
        >
          {grown.map((one) => (
            <Grows
              key={one.tendy.id}
              grown={one}
              live={live}
              ties={null}
              as={as === "cards" ? "card" : "row"}
              needs="lines"
              column={null}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export const DrawnPlots = drawn(Plots, ({ props }) => (
  <Reading find={(live) => live} missing={{ words: WORDS.away }}>
    {(live) => <Planted name={props.name} starts={props.as} live={live} />}
  </Reading>
));
