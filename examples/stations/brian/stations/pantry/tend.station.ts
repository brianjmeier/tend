import { realStationIo } from "./lib/station-io";
import { randomUUID } from "node:crypto";

import values from "tend/settings"

import { pantrySettingsOf } from "./settings"
import { createPantryStation } from "./station"

const io = realStationIo(process.env);

export default createPantryStation(pantrySettingsOf(values), { now: io.clock.now, newId: () => io.newId().slice(0, 8), environment: process.env, commands: io.commands, wait: io.wait })
