import type { Acts, AskView } from "../../../../packages/view/src/index";
import { PagePreview } from "../descriptions/page-preview";
import { DrawnLive } from "../transcript/markdown";
import { ShowPress } from "./call-parts";
import { AskStanding } from "./standing";
import { cx } from "../kit/icons";

export const hasContent = (view: AskView): boolean =>
  view.wants.kind === "answer" &&
  (view.titleIsSubject === true ||
    view.argument !== null ||
    (view.raisedBy === "itself" && view.why !== null) ||
    view.questions.some((one) => one.when !== undefined));

// The work leads. A question without a separate subject keeps its own
// heading, in the same voice as the questions on a map.
export function AskContent({
  view,
  why,
  act,
  heading,
  compact = false,
}: {
  readonly view: AskView;
  readonly why: string | null;
  readonly act: Acts;
  readonly heading?: string;
  readonly compact?: boolean;
}) {
  const Heading = compact ? "p" : heading === undefined ? "h3" : "h2";
  const mapped =
    view.shared !== undefined ||
    view.questions.some((one) => one.when !== undefined);
  return (
    <div className={cx("flex min-w-0 flex-col gap-2.5", compact && "mt-2")}>
      {view.titleIsSubject ? (
        <Heading
          id={heading}
          className={cx(
            "m-0 font-semibold text-ink [overflow-wrap:anywhere]",
            compact ? "text-page-heading" : "text-figure",
          )}
        >
          <DrawnLive text={view.title} drawn={view.wordsDrawn} />
        </Heading>
      ) : null}
      {view.shared === undefined ? (
        <Evidence view={view} why={why} act={act} compact={compact} />
      ) : (
        view.shared.sources
          .filter(
            (source) =>
              (source.questions.length > 1 &&
                source.titleIsSubject &&
                source.title !== view.title) ||
              source.why !== null ||
              source.argument !== null ||
              source.holdsUp !== null ||
              source.changed !== null ||
              source.overdue !== null,
          )
          .map((source) => (
            <div key={source.key} className="flex min-w-0 flex-col gap-1.5">
              <div className="text-meta font-medium text-muted wrap-anywhere">
                {source.who.name}
                {source.titleIsSubject && source.title !== view.title ? (
                  <span className="text-ink">
                    {" "}
                    ·{" "}
                    <DrawnLive text={source.title} drawn={source.wordsDrawn} />
                  </span>
                ) : null}
              </div>
              <Evidence
                view={source}
                why={source.why}
                act={act}
                compact={compact}
              />
              <AskStanding view={source} />
            </div>
          ))
      )}
      {view.titleIsSubject || mapped ? null : (
        <Heading
          id={heading}
          className="m-0 border-t border-line pt-3 text-ui font-medium text-ink [overflow-wrap:anywhere]"
        >
          <DrawnLive text={view.title} drawn={view.wordsDrawn} />
        </Heading>
      )}
      {mapped && !view.titleIsSubject && heading !== undefined ? (
        <span id={heading} className="sr-only">
          {view.title}
        </span>
      ) : null}
    </div>
  );
}

function Evidence({
  view,
  why,
  act,
  compact,
}: {
  readonly view: AskView;
  readonly why: string | null;
  readonly act: Acts;
  readonly compact: boolean;
}) {
  const shown = view.argument;
  const Context = compact ? "div" : "p";
  return (
    <>
      {why === null ? null : (
        <Context
          data-ask-why=""
          className="m-0 max-w-[72ch] whitespace-pre-wrap text-prose text-ink [overflow-wrap:anywhere]"
        >
          <DrawnLive text={why} drawn={view.wordsDrawn} />
        </Context>
      )}
      {shown === null ? null : (
        <>
          {shown.preview === undefined ? null : (
            <PagePreview
              drawing={shown.preview}
              maker={view.who.name}
              name={shown.title ?? view.title}
            />
          )}
          <div className="flex min-w-0">
            <ShowPress
              shown={shown}
              asker={view.who.name}
              hint={null}
              onAct={act}
            />
          </div>
        </>
      )}
    </>
  );
}
