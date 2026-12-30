import { createContext, useContext, type ReactNode } from "react";

import {
  bindsSource,
  COMPONENTS,
  declaredIn,
  isComponent,
  type ComponentName,
  type Region,
} from "../../../../../packages/protocol/src/index";
import type {
  BoardRegion,
  ProposalView,
  SourceView,
} from "../../../../../packages/view/src/index";
import {
  linkedContent,
  onlyOnTheBoard,
} from "../../../../../packages/view/src/fill";
import { cx, Icon } from "../../kit/icons";
import { Guard, IN_PLACE, Trouble } from "../could-not-draw";
import { RegionHeading, RENDERS } from "./regions";
import { DrawnPieces } from "./press";
import { changeWords } from "../card";
import { LiveData, useLive, GARDEN_IN_VIEW } from "../live";
import { DrawEvidence } from "../../asks/ask-content";

const InsideComponent = createContext(false);

const leftToTheBoard = (
  inside: boolean,
  view: SourceView | null,
): string | null =>
  inside &&
  view !== null &&
  view.shape !== "component" &&
  view.shape !== "reference"
    ? onlyOnTheBoard(view.shape)
    : null;

export function RegionBody({
  region,
  view,
  trouble,
}: {
  readonly region: Region;
  readonly view: SourceView | null;
  readonly trouble: string | null;
}) {
  const name = region.title ?? region.id;
  const left = leftToTheBoard(useContext(InsideComponent), view);
  if (trouble !== null)
    return <Trouble words={`${name} cannot be drawn: ${trouble}`} />;
  if (left !== null)
    return <Trouble words={`${name} cannot be drawn: ${left}`} />;
  if (view?.shape === "reference")
    return <ReferencedRegion reference={view.view} />;
  if (view?.shape === "component") {
    return (
      <>
        {region.title === null ? null : (
          <div className="flex-none px-4 pt-3">
            <RegionHeading
              title={region.title}
              count={null}
              said={null}
              voice="quiet"
              end={null}
            />
          </div>
        )}
        <ComponentRegions
          regions={view.view.regions}
          titled={region.title !== null}
        />
      </>
    );
  }
  const component = region.component;
  if (view === null || !bindsSource(region) || !isComponent(component)) {
    return (
      <>
        <RegionHeading
          title={region.title}
          count={null}
          said={null}
          voice="quiet"
          end={null}
        />
        <p className="m-0 flex items-center gap-2 text-meta text-muted">
          <Icon name="clock" size={13} />
          Nothing has arrived here yet.
        </p>
      </>
    );
  }
  if (view.shape !== COMPONENTS[component]) {
    return (
      <Trouble
        words={`${name} could not draw: ${region.source.name} sent ${view.shape}, and ${component} shows ${COMPONENTS[component]}.`}
      />
    );
  }
  const Render = RENDERS[component] as (props: {
    readonly title: string | null;
    readonly view: unknown;
  }) => ReactNode;
  return (
    <Guard
      name={name}
      given={[region.id, bindsSource(region) ? region.source : null, view]}
      failing={IN_PLACE}
    >
      <Render title={region.title} view={view.view} />
    </Guard>
  );
}

export function Proposed({
  proposal,
  name,
}: {
  readonly proposal: ProposalView;
  readonly name: string;
}) {
  return (
    <p
      className="m-0 min-w-0 text-meta text-muted [overflow-wrap:anywhere]"
      data-proposal={proposal.id}
    >
      Proposed by {proposal.by} · {changeWords(proposal, name)}
    </p>
  );
}

const FILLS: ReadonlySet<string> = new Set<ComponentName>([
  "canvas",
  "conversation",
  "gardens",
  "drawn",
]);

const fills = (region: Region): boolean =>
  !bindsSource(region) || FILLS.has(region.component);

const PADDING: Readonly<Partial<Record<string, string>>> = {
  "tendy-header": "px-4 py-1",
  conversation: "px-2 py-2",
};

const paddingOf = (region: Region, view: SourceView | null): string => {
  if (region.component === "canvas" && view !== null) return "";
  if (view?.shape === "component") return "";
  return declaredIn(PADDING, region.component) ?? "px-4 py-3";
};

function RegionSection({ shown }: { readonly shown: BoardRegion }) {
  const { region, view, trouble } = shown;
  return (
    <section
      data-region={region.id}
      data-component={region.component}
      className={cx(
        "flex min-w-0 flex-col overflow-hidden",
        !bindsSource(region) && "@container",
        fills(region) ? "flex-1" : "flex-none",
      )}
    >
      <div
        className={cx(
          "flex min-h-0 min-w-0 flex-1 flex-col",
          paddingOf(region, view),
        )}
      >
        <RegionBody region={region} view={view} trouble={trouble} />
      </div>
    </section>
  );
}

const titledOnce = (
  regions: readonly BoardRegion[],
  titled: boolean,
): readonly BoardRegion[] =>
  titled && regions.length === 1
    ? regions.map((shown) => ({
        ...shown,
        region: { ...shown.region, title: null },
      }))
    : regions;

function ComponentRegions({
  regions,
  titled,
}: {
  readonly regions: readonly BoardRegion[];
  readonly titled: boolean;
}) {
  return (
    <InsideComponent.Provider value={true}>
      <div
        className="flex min-w-0 flex-1 flex-col gap-2"
        data-component-regions=""
      >
        {titledOnce(regions, titled).map((shown) => (
          <RegionSection key={shown.region.id} shown={shown} />
        ))}
      </div>
    </InsideComponent.Provider>
  );
}

function ReferencedRegion({
  reference,
}: {
  readonly reference: Extract<SourceView, { shape: "reference" }>["view"];
}) {
  const live = useLive();
  const drawNote = useContext(DrawEvidence);
  const { garden, name, shown, note } = reference;
  const content = linkedContent(shown.view);
  return (
    <div className="flex min-w-0 flex-col gap-2" data-linked-garden={garden}>
      <button
        type="button"
        className="max-w-full min-h-11 self-start rounded-control px-2 py-1 text-left text-meta wrap-anywhere text-accent hover:bg-accent-wash focus-visible:outline-2 focus-visible:outline-accent"
        onClick={() =>
          live.act({ kind: "open", subject: { kind: "tendy", tendy: garden } })
        }
      >
        Open {name} · {shown.region.title ?? shown.region.id}
      </button>
      <LiveData live={{ ...live, here: garden, inView: GARDEN_IN_VIEW }}>
        {note !== undefined ? (
          note.kind === "drawn" && drawNote !== null ? (
            drawNote(note.text, garden)
          ) : (
            <p className="m-0 text-meta text-muted">
              {note.kind === "open"
                ? note.why
                : "Open the child garden to see this note."}
            </p>
          )
        ) : content.kind === "drawing" ? (
          <DrawnPieces
            key={JSON.stringify(content.drawing.pieces)}
            by={content.by}
            pieces={content.drawing.pieces}
            on={content.drawing.on}
          />
        ) : content.kind === "inline" ? (
          <InsideComponent.Provider value={false}>
            <RegionBody
              region={shown.region}
              view={shown.view}
              trouble={shown.trouble}
            />
          </InsideComponent.Provider>
        ) : (
          <p className="m-0 text-meta text-muted">
            Open the child garden to see this region and use its controls.
          </p>
        )}
      </LiveData>
    </div>
  );
}
