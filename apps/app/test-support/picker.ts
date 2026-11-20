import type { RecentModel } from "../../../packages/protocol/src/index"
import type { PickerHost, Recents } from "../src/kit/route-picker"

export const TEST_VIEWER = { timeZone: "UTC", locale: "en-US" } as const

export const heldRecents = (recent: readonly RecentModel[], noted: RecentModel[]): Recents => ({
  read: async () => recent,
  note: (model) => {
    noted.push(model)
  },
})

export const pickerHost = (now: number, recents: Recents): PickerHost => ({ now, viewer: TEST_VIEWER, recents })

export const UNSAID = { route: null, price: null, context: null, output: null, reasoning: null, images: null } as const
