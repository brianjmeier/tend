import { Region } from "../../../../../../packages/kit/src/parts/region/region";
import {
  isComponent,
  regionWords,
  type Erased,
} from "../../../../../../packages/protocol/src/index";
import type {
  BoardRegion,
  ProposalView,
} from "../../../../../../packages/view/src/index";
import { Proposed, RegionBody } from "../../region-kinds/region-body";
import { WIDTHS } from "../../region-kinds/regions";
import { FRAMES, UNFRAMED, type Width } from "../../region-kinds/frames";
import { useOffered } from "../../../kit/offered";
import { regionPlacedIn, useLive, type Live } from "../../live";
import { drawn } from "../drawing";
import { cx } from "../../../kit/icons";
import { useCardLook } from "../../outlined";
import { Card, regionAbout, regionErased } from "../../card";
import { useOnBoard } from "../../canvas-holds";
import { useDrawingNamer, type DrawingNamer } from "../../drawing-name";

export const cardNameOf = (shown: BoardRegion, named: DrawingNamer): string => {
  const view = shown.view;
  if (view?.shape === "reference")
    return `${view.view.name} · ${regionWords(view.view.shown.region)}`;
  if (view?.shape === "drawing")
    return named(shown.region.title, view.view.drawing);
  if (view?.shape === "canvas" && view.view.drawn !== null)
    return named(shown.region.title, view.view.drawn.drawing);
  return regionWords(shown.region);
};

const widthOf = (component: string): Width =>
  isComponent(component) ? WIDTHS[component] : "reading";

const emptyCanvas = (shown: BoardRegion): boolean =>
  shown.view?.shape === "canvas" && shown.view.view.drawn === null;

const drawnOnIt = (shown: BoardRegion): boolean =>
  shown.view?.shape === "drawing" ||
  (shown.view?.shape === "canvas" && shown.view.view.drawn !== null);

export const shownErased = (shown: BoardRegion): Erased | null =>
  regionErased(shown.region.id, drawnOnIt(shown) ? "drawn" : "region");

function Changes({
  shown,
  proposals,
}: {
  readonly shown: BoardRegion;
  readonly proposals: readonly ProposalView[];
}) {
  const offers = useOffered();
  const named = useDrawingNamer();
  if (proposals.length === 0 || !offers.arrangeBoards) return null;
  const name = cardNameOf(shown, named);
  return (
    <div
      className="flex flex-col gap-1 rounded-card bg-accent-wash px-4 py-[6px]"
      data-proposals={shown.region.id}
    >
      {proposals.map((proposal) => (
        <Proposed key={proposal.id} proposal={proposal} name={name} />
      ))}
    </div>
  );
}

export function Shown({
  shown,
  live,
  body,
}: {
  readonly shown: BoardRegion;
  readonly live: Live;
  readonly body: "drawn" | "not drawn";
}) {
  const look = useCardLook(shown.region.id);
  const name = cardNameOf(shown, useDrawingNamer());
  const added = shown.proposals.some((proposal) => proposal.change === "add");
  const headed =
    body === "drawn" &&
    (drawnOnIt(shown) ||
      (added && emptyCanvas(shown) && shown.region.title !== null));
  const said = headed
    ? shown.proposals.filter((proposal) => proposal.change !== "add")
    : shown.proposals;
  const framed =
    useOnBoard() &&
    body === "drawn" &&
    shown.view !== null &&
    shown.view.shape !== "drawing" &&
    shown.view.shape !== "canvas";
  const width = widthOf(shown.region.component);
  return (
    <Card
      tendy={live.here}
      about={regionAbout(shown.region.id, name)}
      name={name}
      proposals={shown.proposals}
      erases={body === "drawn" ? shownErased(shown) : null}
      as="section"
      look={cx(
        "flex flex-col gap-2 empty:hidden",
        look,
        framed ? FRAMES[width].look : UNFRAMED,
      )}
      marks={
        body === "drawn"
          ? {
              "data-card": shown.region.id,
              "data-region-part": shown.region.id,
              "data-component": shown.region.component,
              ...(framed ? { "data-drawing-card": "" } : {}),
              ...FRAMES[width].marks,
            }
          : { "data-card": shown.region.id, "data-changes-of": shown.region.id }
      }
    >
      <Changes shown={shown} proposals={said} />
      {body === "not drawn" ? null : (
        <RegionBody
          region={shown.region}
          view={shown.view}
          trouble={shown.trouble}
        />
      )}
    </Card>
  );
}

export const DrawnRegion = drawn(Region, ({ props }) => {
  const offered = useOffered();
  const live = useLive();
  const placed = regionPlacedIn(live, props.region, offered);
  return placed?.kind === "shown" ? (
    <Shown shown={placed.shown} live={live} body="drawn" />
  ) : null;
});
