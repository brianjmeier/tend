import { useEffect, useState } from "react";

import type { RecentModel } from "../../../../packages/protocol/src/index";
import type { Recents } from "./route-picker";

export const useRecentModels = (recents: Recents): readonly RecentModel[] => {
  const [recent, setRecent] = useState<readonly RecentModel[]>([]);
  useEffect(() => {
    let open = true;
    void recents.read().then((read) => {
      if (open) setRecent(read);
    });
    return () => {
      open = false;
    };
  }, []);
  return recent;
};
