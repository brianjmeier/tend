import { askKeptOf, regionNameOf, shownRegions, titleOf, type CardNaming, type PageId, type TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"

export const namingIn =
  (data: Data) =>
  (tendy: TendyId): CardNaming => {
    const kept = data.tendies.find((one) => one.id === tendy)
    const regions = kept === undefined ? [] : shownRegions(kept.board)
    const showing = (page: PageId): readonly string[] => data.drawn.flatMap((one) => (one.by === tendy && one.view.kind === "page" && one.view.page === page ? [one.region] : []))
    return {
      page: (page) => regionNameOf(regions, showing(page), page),
      region: (region) => titleOf(regions, region),
      ask: (ask) => {
        const held = data.asks.find((one) => one.id === ask)
        return held === undefined ? null : askKeptOf(held, true)
      },
    }
  }

export const NO_NAMING = (): CardNaming => ({ page: (page) => page, region: (region) => region, ask: () => null })
