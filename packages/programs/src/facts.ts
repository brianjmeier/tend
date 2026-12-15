import { MODEL_FACT, shortModel, type Fact } from "../../protocol/src/index"

const compactNumber = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, ""))

export const tokensOf = (count: number): string => {
  if (count >= 1_000_000) return `${compactNumber(Math.round(count / 100_000) / 10)}m`
  if (count >= 1000) return `${compactNumber(Math.round(count / 100) / 10)}k`
  return String(count)
}

export const wholePercent = (percent: number): number => Math.max(0, Math.min(100, Math.round(percent)))

export const contextFact = (tokens: number, window: number | null): Fact => {
  const percent = window === null || window <= 0 ? "" : ` (${wholePercent((tokens / window) * 100)}%)`
  return { id: "context", label: "context", value: `${tokensOf(tokens)}${window === null ? "" : ` / ${tokensOf(window)}`}${percent}` }
}

export const modelFact = (model: string): Fact => ({ id: MODEL_FACT, label: "model", value: shortModel(model) })

export const amountOf = (cost: number): string => (cost >= 10 ? cost.toFixed(0) : cost.toFixed(2))

export const costFact = (cost: number): Fact => ({ id: "cost", label: "cost", value: `$${amountOf(cost)}` })
