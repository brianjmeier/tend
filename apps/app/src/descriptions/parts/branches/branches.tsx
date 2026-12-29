import { useState } from "react";

import { Branch } from "../../../../../../packages/kit/src/parts/branch/branch";
import { Branches } from "../../../../../../packages/kit/src/parts/branches/branches";
import { diagramStateOf } from "../../../../../../packages/kit/src/parts/diagram/shared";
import { cx, Icon } from "../../../kit/icons";
import { choiceClass, pressClass } from "../../../kit/primitives";
import { Tip } from "../../../kit/tip";
import { Card } from "../../card";
import { useLive } from "../../live";
import { BadgeChip } from "../badge/badge";
import {
  drawn,
  Framed,
  HELD_FRAME,
  Nothing,
  READING_WIDE_IN_ITS_ROOM,
  useFrameLook,
  useSizedBy,
} from "../drawing";
import { Linked } from "../../../transcript/markdown";

const stateOf = (branch: {
  readonly name: string;
  readonly state: unknown;
}) => {
  const parsed = diagramStateOf(branch.state, `of ${branch.name}`);
  return parsed.kind === "read" ? parsed.value : null;
};

export const DrawnBranch = drawn(Branch, ({ props, held }) => {
  const live = useLive();
  const state = stateOf(props);
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name: props.name }}
      name={props.name}
      proposals={[]}
      erases={null}
      as="section"
      look={useFrameLook(HELD_FRAME)}
      marks={{ "data-branch": props.name }}
    >
      <div
        data-spans=""
        className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <h4 className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
            {props.name}
          </h4>
          {props.summary === "" ? null : (
            <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
              <Linked text={props.summary} />
            </p>
          )}
        </div>
        {state === null ? null : (
          <BadgeChip words={state.words} tone={state.tone} />
        )}
      </div>
      <Framed>
        <div className="flex min-w-0 flex-col gap-2.5">
          {held(props.children) ?? <Nothing />}
        </div>
      </Framed>
    </Card>
  );
});

export const DrawnBranches = drawn(Branches, ({ props, kept }) => {
  const branches = kept(props.children, Branch);
  const [selected, setSelected] = useState(0);
  const [comparing, setComparing] = useState(false);
  const sizedBy = useSizedBy();
  if (branches.length === 0) return <Nothing />;
  const primary = Math.min(selected, branches.length - 1);
  const secondary =
    primary > 0 ? primary - 1 : Math.min(1, branches.length - 1);
  const compareLabel = comparing
    ? "Show one branch at a time"
    : "Compare two branches side by side";
  return (
    <section
      data-branches={props.mode}
      data-wide=""
      className={cx(
        sizedBy === "its room" &&
          cx("@container/branches", READING_WIDE_IN_ITS_ROOM),
        "flex w-full min-w-0 flex-col gap-2.5",
      )}
    >
      <div
        data-spans=""
        className="flex min-w-0 flex-wrap items-center justify-between gap-2"
      >
        <h3 className="m-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">
          {props.name}
        </h3>
        <Tip detail={null} keys={null} text={compareLabel}>
          <button
            type="button"
            aria-label={compareLabel}
            aria-pressed={comparing}
            className={pressClass("quiet")}
            onClick={() => setComparing((was) => !was)}
          >
            <Icon name={comparing ? "split_down" : "split_right"} size={14} />
            {comparing ? "Single" : "Compare"}
          </button>
        </Tip>
      </div>
      <div
        role="tablist"
        aria-label={props.name}
        className="flex min-w-0 flex-wrap items-center gap-1.5"
      >
        {branches.map((branch, at) => {
          const active = at === primary || (comparing && at === secondary);
          const state = stateOf(branch.props);
          return (
            <div key={at} className="flex min-w-0 items-center gap-1.5">
              {props.mode === "versions" && at > 0 ? (
                <span aria-hidden="true" className="text-muted">
                  <Icon name="right" size={12} />
                </span>
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelected(at)}
                className={choiceClass(active)}
              >
                <span className="[overflow-wrap:anywhere]">
                  {branch.props.name}
                </span>
                {state === null ? null : (
                  <BadgeChip words={state.words} tone={state.tone} />
                )}
              </button>
            </div>
          );
        })}
      </div>
      {comparing ? (
        <div
          data-beside=""
          className={cx(
            "grid items-start gap-3",
            sizedBy === "its room"
              ? "grid-cols-1 @min-[760px]/branches:grid-cols-2"
              : "grid-cols-2",
          )}
        >
          <div className="min-w-0">{branches[secondary]?.drawn}</div>
          <div className="min-w-0">{branches[primary]?.drawn}</div>
        </div>
      ) : (
        <div className="min-w-0">{branches[primary]?.drawn}</div>
      )}
    </section>
  );
});
