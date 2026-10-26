import { BRIAN_WORKING_HOURS, type WorkingHoursConfig } from "../lib/working-hours"

export const ALWAYS_WORKING: WorkingHoursConfig = { ...BRIAN_WORKING_HOURS, days: [0, 1, 2, 3, 4, 5, 6], start: 0, end: 24 }
