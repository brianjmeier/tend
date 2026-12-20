import { useEffect, useState } from "react";

import type { HostsRead } from "../../../../packages/view/src/set-up";

export type ReadHosts = () => Promise<HostsRead>;

export const useHosts = (read: ReadHosts): HostsRead => {
  const [hosts, setHosts] = useState<HostsRead>({ kind: "reading" });
  useEffect(() => {
    let live = true;
    void read().then((heard) => {
      if (live) setHosts(heard);
    });
    return () => {
      live = false;
    };
  }, [read]);
  return hosts;
};
