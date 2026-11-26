import type { z } from "zod/v4"

import { drawsAs, heldBy } from "../../../../../../packages/kit/src/check"
import type { Holds } from "../../../../../../packages/kit/src/part"
import type { Press } from "../../../../../../packages/kit/src/parts/press/press"

export type HeldPress = z.infer<typeof Press.props>

const isPress = (child: unknown): child is { readonly props: HeldPress } => drawsAs(child)

export const heldPresses = (holds: Holds, children: readonly unknown[]): readonly HeldPress[] =>
  children.filter((child) => heldBy(holds, child)).filter(isPress).map((child) => child.props)
