import { MODEL_FACT, shortModel, type Fact, type Gauge } from "../../protocol/src/index"

const compactNumber = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, ""))

export const tokensOf = (count: number): string => {
  if (count >= 1_000_000) return `${compactNumber(Math.round(count / 100_000) / 10)}m`
  if (count >= 1000) return `${compactNumber(Math.round(count / 100) / 10)}k`
  return String(count)
}

export const wholePercent = (percent: number): number => Math.max(0, Math.min(100, Math.round(percent)))

export const saidFact = (id: string, label: string, value: string): Fact => ({ id, label, value, gauge: null })

export const gaugeOf = (used: number | null, size: number | null, percent: number | null): Gauge | null => {
  const share = percent ?? (used === null || size === null || size <= 0 ? null : (used / size) * 100)
  return share === null ? null : { used: used === null ? null : Math.round(used), size: size === null || size <= 0 ? null : Math.round(size), percent: wholePercent(share) }
}

export const contextFact = (tokens: number, window: number | null): Fact => {
  const gauge = gaugeOf(tokens, window, null)
  const percent = gauge === null ? "" : ` (${gauge.percent}%)`
  return { id: "context", label: "context", value: `${tokensOf(tokens)}${window === null ? "" : ` / ${tokensOf(window)}`}${percent}`, gauge }
}

export const modelFact = (model: string): Fact => saidFact(MODEL_FACT, "model", shortModel(model))

export const amountOf = (cost: number): string => (cost >= 10 ? cost.toFixed(0) : cost.toFixed(2))

export const costFact = (cost: number): Fact => saidFact("cost", "cost", `$${amountOf(cost)}`)
