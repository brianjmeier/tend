import { BRING } from "./bring";
import { DECIDE } from "./decide";
import { HERO } from "./hero";
import { partsScene } from "./parts";
import { SEE } from "./see";
import type { Scene } from "./timeline";
import { YOURS, YOURS_PREVIEW } from "./yours";

type Staged = (features: ReadonlySet<string>) => Scene;

export const SCENES: Readonly<Record<string, Staged>> = {
  hero: () => HERO,
  see: () => SEE,
  decide: () => DECIDE,
  yours: (features) => (features.has(YOURS_PREVIEW) ? YOURS : DECIDE),
  bring: () => BRING,
  parts: partsScene,
};

export const sceneOf = (name: string, features: ReadonlySet<string>): Scene =>
  (SCENES[name] ?? SCENES.decide!)(features);
