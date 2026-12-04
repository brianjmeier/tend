import type { RecentModel } from "../../../packages/protocol/src/index"
import type { PickerHost, Recents } from "../src/kit/route-picker"

export const TEST_VIEWER = { timeZone: "UTC", locale: "en-US" } as const

export const heldRecents = (recent: readonly RecentModel[], noted: RecentModel[]): Recents => ({
  read: async () => recent,
  note: (model) => {
    noted.push(model)
  },
})

export const pickerHost = (recents: Recents): PickerHost => ({ recents })

export const UNSAID = { route: null, price: null, context: null, output: null, reasoning: null, images: null } as const
