import { useState } from "react";

import {
  Plots,
  PLOTS_AS,
} from "../../../../../../packages/kit/src/parts/plots/plots";
import { isShown } from "../../../../../../packages/view/src/backyards";
import { NEW_TENDY } from "../../../../../../packages/view/src/index";
import { cx, type IconName } from "../../../kit/icons";
import { useOffered } from "../../../kit/offered";
import { useTouched } from "../../../screen/on-screen";
import { Press } from "../../../kit/primitives";
import { Segmented } from "../../../kit/segmented";
import { useLive, type Live } from "../../live";
import { drawn } from "../drawing";
import { grownOf, Grows, type Grown } from "../plot/plot";
import { QuestionsFirst } from "./questions";

type As = (typeof PLOTS_AS)[number];

const WORDS = {
  show: "Show gardens as",
  cards: "Cards",
  rows: "Rows",
  none: "Nothing grows here yet.",
} as const;

const GLYPHS: Readonly<Record<As, IconName>> = { cards: "grid", rows: "list" };

const PLOT_OPTIONS = PLOTS_AS.map((value) => ({
  value,
  label: WORDS[value],
  touchIcon: GLYPHS[value],
}));

export const growingIn = (live: Live): readonly Grown[] =>
  live.data.tendies
    .filter((tendy) => tendy.parent === live.here && isShown(live.data, tendy))
    .flatMap((tendy) => grownOf(live, tendy.id) ?? []);

function Planted({
  name,
  starts,
}: {
  readonly name: string;
  readonly starts: As;
}) {
  const live = useLive();
  const grown = growingIn(live);
  const roster = (
    <Roster name={name} starts={starts} live={live} grown={grown} />
  );
  if (!useTouched()) return roster;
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
          <span
            data-plots-count=""
            className="text-meta tabular-nums text-muted"
          >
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
              column={null}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export const DrawnPlots = drawn(Plots, ({ props }) => (
  <Planted name={props.name} starts={props.as} />
));
