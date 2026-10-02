import { randomUUID } from "node:crypto";

import values from "tend/settings"

import { pantrySettingsOf } from "./settings"
import { createPantryStation } from "./station"

export default createPantryStation(pantrySettingsOf(values), { now: Date.now, newId: () => randomUUID().slice(0, 8), environment: process.env })
