import { useState } from "react";

import type { Call } from "../../../packages/client/src/index";
import type { FilePorts } from "../src/composer/attachments";
import { sendsOpenKey, type Stashes } from "../src/composer/stash";
import { outboxOf, type Outbox } from "../src/conversation/outbox";
import type { UploadClock } from "../src/conversation/upload";
import { useOutbox } from "../src/conversation/use-outbox";
import { NOWHERE, type Place } from "../src/shell/tabs";
import { pickingNothing } from "./files";

/** Storage where one Tendy's messages on their way stand in the place given. */
const openAt = new WeakMap<Place, string>();

const sendsIn =
  (place: Place): Stashes =>
  (key) =>
    key === sendsOpenKey("window")
      ? {
          read: () => openAt.get(place) ?? null,
          write: (text) => void openAt.set(place, text),
        }
      : place;

export const outboxIn = (
  call: Call,
  timers: UploadClock,
  place: Place = NOWHERE,
): Outbox =>
  outboxOf({
    call,
    timers,
    stashes: sendsIn(place),
    from: "window",
    files: pickingNothing,
    phone: null,
  });

export const useOutboxIn = (
  call: Call,
  timers: UploadClock,
  place: Place,
  files: Pick<FilePorts, "read" | "kept"> = pickingNothing,
): Outbox => {
  const [ports] = useState(() => ({
    call,
    timers,
    stashes: sendsIn(place),
    from: "window" as const,
    files,
  }));
  return useOutbox(ports);
};
