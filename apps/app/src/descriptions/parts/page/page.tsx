import { Page } from "../../../../../../packages/kit/src/parts/page/page";
import type { BoardRegion } from "../../../../../../packages/view/src/index";
import { CanvasShown, RENDERS } from "../../region-kinds/regions";
import { UNFRAMED } from "../../region-kinds/frames";
import { useOffered } from "../../../kit/offered";
import { regionPlacedIn, Unread, useLive, type Live } from "../../live";
import { drawn } from "../drawing";
import { cx } from "../../../kit/icons";
import { useCardLook } from "../../outlined";
import { Card, regionAbout } from "../../card";
import { cardNameOf, shownErased } from "../region/region";
import { useDrawingNamer } from "../../drawing-name";

const WORDS = { nothing: "Nothing is drawn here yet." } as const;

function Drawing({ shown }: { readonly shown: BoardRegion }) {
  const view = shown.view;
  if (view === null)
    return <Unread missing={{ words: shown.trouble ?? WORDS.nothing }} />;
  if (view.shape === "canvas")
    return <CanvasShown title={shown.region.title} view={view.view} />;
  if (view.shape === "drawing")
    return <RENDERS.drawn title={shown.region.title} view={view.view} />;
  return null;
}

function Paged({
  shown,
  live,
}: {
  readonly shown: BoardRegion;
  readonly live: Live;
}) {
  const look = useCardLook(shown.region.id);
  const name = cardNameOf(shown, useDrawingNamer());
  return (
    <Card
      tendy={live.here}
      about={regionAbout(shown.region.id, name)}
      name={name}
      proposals={[]}
      erases={shownErased(shown)}
      as="section"
      look={cx("flex flex-col", UNFRAMED, look)}
      marks={{
        "data-page-part": shown.region.id,
        "data-card": shown.region.id,
      }}
    >
      <Drawing shown={shown} />
    </Card>
  );
}

export const DrawnPage = drawn(Page, ({ props }) => {
  const offered = useOffered();
  const live = useLive();
  const placed = regionPlacedIn(live, props.region, offered);
  return placed?.kind === "shown" ? (
    <Paged shown={placed.shown} live={live} />
  ) : null;
});
