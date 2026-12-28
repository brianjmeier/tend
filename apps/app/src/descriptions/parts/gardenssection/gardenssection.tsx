import { useState } from "react";

import {
  GardenIfSet,
  GardenSettingsAt,
  PAGE,
} from "../gardensettings/gardensettings";
import type { Opened } from "../settings/opened";

export function GardensOwn({ port, at }: Opened) {
  const [opened] = useState(() => port.garden);
  const garden =
    opened === null
      ? null
      : (at.facts.gardens.find((one) => one.id === opened) ?? null);
  return (
    <>
      {garden === null ? null : (
        <GardenSettingsAt
          key={garden.id}
          at={at}
          garden={garden.id}
          shows="set here"
          face={PAGE}
        />
      )}
      {at.facts.gardens
        .filter((one) => one.id !== garden?.id)
        .map((one) => (
          <GardenIfSet key={one.id} at={at} garden={one.id} />
        ))}
    </>
  );
}
