import type { Tend } from "tend"

import { asksOf, type Asked } from "./asked"
import { mainRead } from "./backlog"
import { buildsKept, type Builds } from "./builds"
import { beingBuilt, workedOf, type BeingBuilt, type Seen, type Worked } from "./shown"
import { standingOf, type Standing } from "./work"

export type Desk = { readonly seen: readonly Seen[]; readonly asked: Asked; readonly builds: Builds; readonly worked: Worked; readonly building: readonly BeingBuilt[]; readonly standing: Standing; readonly now: number }

export const deskOf = async (tend: Tend): Promise<Desk> => {
  const main = await mainRead(tend)
  const builds = await buildsKept(tend.store)
  const asked = asksOf(tend)
  const standing = standingOf(tend)
  const worked = workedOf(builds, standing)
  return { seen: main.seen, asked, builds, worked, building: beingBuilt(main.seen, asked, worked), standing, now: tend.world.clock.now() }
}

export type DeskRead = { readonly kind: "desk"; readonly desk: Desk } | { readonly kind: "unread"; readonly why: string }

export const deskRead = (tend: Tend): Promise<DeskRead> =>
  deskOf(tend).then(
    (desk): DeskRead => ({ kind: "desk", desk }),
    (error: unknown): DeskRead => ({ kind: "unread", why: error instanceof Error ? error.message : String(error) }),
  )
