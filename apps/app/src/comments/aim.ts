import { useContext, useMemo } from "react";

import type { PageId, TendyId } from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import type { Places } from "../transcript/places";
import { CommentsContext } from "./context";
import { useNamedCard } from "./naming";

export const pageShown = (data: Data, tendy: TendyId, page: PageId): boolean =>
  data.pages.some((held) => held.tendy === tendy && held.page === page) &&
  data.drawn.some(
    (drawn) =>
      drawn.by === tendy &&
      drawn.view.kind === "page" &&
      drawn.view.tendy === tendy &&
      drawn.view.page === page,
  );

export const usePlaces = (data: Data, tendy: TendyId): Places | null => {
  const commenting = useContext(CommentsContext);
  const namedCard = useNamedCard();
  return useMemo(
    () =>
      commenting === null
        ? null
        : {
            shows: (page: PageId) => pageShown(data, tendy, page),
            named: namedCard(commenting.naming(tendy), tendy),
            open: (thread) => {
              if (thread.about.kind === "page")
                commenting.aimAt({
                  tendy,
                  page: thread.about.page,
                  thread: thread.id,
                });
            },
          },
    [commenting, data, tendy, namedCard],
  );
};
