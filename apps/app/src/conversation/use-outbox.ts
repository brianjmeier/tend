import { useContext, useEffect, useMemo } from "react";

import { SharedContext } from "../phone/share";
import { outboxOf, type Outbox, type OutboxPorts } from "./outbox";

/** The page's one owner of messages on their way, for as long as the page stands. */
export const useOutbox = ({
  call,
  timers,
  stashes,
  from,
  files,
}: Omit<OutboxPorts, "phone">): Outbox => {
  const phone = useContext(SharedContext)?.port ?? null;
  const outbox = useMemo(
    () => outboxOf({ call, timers, stashes, from, files, phone }),
    [call, timers, stashes, from, files, phone],
  );
  useEffect(() => outbox.start(), [outbox]);
  return outbox;
};
