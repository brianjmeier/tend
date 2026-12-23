import { createContext, useContext, useState, type ReactNode } from "react";

import { RouteField } from "../../../../../../packages/kit/src/parts/routefield/routefield";
import { fromPress } from "../../../kit/dropdown";
import {
  NO_LADDER,
  NOT_STARTED,
  OPENS_ON_ROUTE,
  routeChoiceWords,
  RoutePicker,
  type LaddersOffered,
  type PickerHost,
  type Picks,
} from "../../../kit/route-picker";
import { drawn, type Setting } from "../drawing";
import { FieldRow, useField } from "../fields";
import { PressButton } from "../../../kit/press-button";

const NOTHING_CHOSEN = "Nothing chosen";

const NOT_OFFERED = "Choosing what this runs on is not offered here.";

const CHOOSE = "Choose";

export type RoutesOffered = {
  readonly picks: Picks;
  readonly ladders: LaddersOffered;
  readonly host: PickerHost;
  readonly onSettings: () => void;
};

const Routes = createContext<RoutesOffered | null>(null);

export function RoutesHere({
  routes,
  children,
}: {
  readonly routes: RoutesOffered | null;
  readonly children: ReactNode;
}) {
  return <Routes.Provider value={routes}>{children}</Routes.Provider>;
}

function Chosen({
  name,
  chosen,
  told,
}: {
  readonly name: string;
  readonly chosen: string;
  readonly told: Setting;
}) {
  const routes = useContext(Routes);
  const [open, setOpen] = useState(false);
  const { held, write } = useField(told, chosen);
  return (
    <FieldRow told={told}>
      <span className="min-w-0 break-words text-ui text-ink">
        {held === "" ? NOTHING_CHOSEN : held}
      </span>
      {routes === null ? (
        <span className="break-words text-meta text-muted">{NOT_OFFERED}</span>
      ) : (
        <RoutePicker
          title={name}
          titleRow="drawn"
          from={fromPress(
            <PressButton look="plain" glyph="program" opens={CHOOSE} />,
          )}
          open={open}
          onOpenChange={setOpen}
          picks={routes.picks}
          chosen={null}
          ladders={routes.ladders}
          ladder={NO_LADDER}
          opens={OPENS_ON_ROUTE}
          host={routes.host}
          now={NOT_STARTED}
          onModel={null}
          onChoose={(choice) => {
            setOpen(false);
            write(routeChoiceWords(choice, routes.picks));
          }}
          onSettings={routes.onSettings}
        />
      )}
    </FieldRow>
  );
}

export const DrawnRouteField = drawn(RouteField, ({ props, set }) => (
  <Chosen name={props.name} chosen={props.chosen} told={set("does")} />
));
