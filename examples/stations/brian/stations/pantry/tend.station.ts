import values from "tend/settings"

import { pantrySettingsOf } from "./settings"
import { createPantryStation } from "./station"

export default createPantryStation(pantrySettingsOf(values))
