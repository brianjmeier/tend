import { measurePairs, type PairResult } from "../../packages/kit/src/token-contrast"
import { S2_DARK, S2_LIGHT } from "../../packages/kit/src/tokens"

export type ThemedPairResult = PairResult & { readonly theme: "light" | "dark" }

export const auditTokens = (): readonly ThemedPairResult[] => [
  ...measurePairs(S2_LIGHT).map((result) => ({ ...result, theme: "light" as const })),
  ...measurePairs(S2_DARK).map((result) => ({ ...result, theme: "dark" as const })),
]
