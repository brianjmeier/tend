import { BRING } from "./bring"
import { DECIDE } from "./decide"
import { HERO } from "./hero"
import { partsScene } from "./parts"
import { SEE } from "./see"
import type { Scene } from "./timeline"
import { YOURS, YOURS_WAITS_ON } from "./yours"

type Staged = (landed: ReadonlySet<string>) => Scene

export const SCENES: Readonly<Record<string, Staged>> = { hero: () => HERO, see: () => SEE, decide: () => DECIDE, yours: (landed) => (landed.has(YOURS_WAITS_ON) ? YOURS : DECIDE), bring: () => BRING, parts: partsScene }

export const sceneOf = (name: string, landed: ReadonlySet<string>): Scene => (SCENES[name] ?? SCENES.decide!)(landed)
