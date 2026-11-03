import type { S2ColourName } from "./tokens"

type Rgb = readonly [number, number, number]
type Palette = Readonly<Record<S2ColourName, string>>

export type PairRule = {
  readonly label: string
  readonly foreground: S2ColourName
  readonly background: S2ColourName
  readonly minimum: 3 | 4.5
}

export type PairResult = PairRule & {
  readonly foregroundValue: string
  readonly backgroundValue: string
  readonly ratio: number
  readonly passes: boolean
}

const STATION_SLOTS = [1, 2, 3, 4, 5, 6] as const

export const CONTRAST_PAIRS: readonly PairRule[] = [
  { label: "Body text on paper", foreground: "ink", background: "paper", minimum: 4.5 },
  { label: "Body text on a conversation turn", foreground: "ink", background: "turn", minimum: 4.5 },
  { label: "Body text on a hovered row", foreground: "ink", background: "hover", minimum: 4.5 },
  { label: "Body text on a selected row", foreground: "ink", background: "selected", minimum: 4.5 },
  { label: "Muted text on paper", foreground: "muted", background: "paper", minimum: 4.5 },
  { label: "Muted text on a selected row", foreground: "muted", background: "selected", minimum: 4.5 },
  { label: "Placeholder text on a card", foreground: "faint", background: "card", minimum: 4.5 },
  { label: "Accent text on paper", foreground: "accent_text", background: "paper", minimum: 4.5 },
  { label: "Accent text on the accent wash", foreground: "accent_text", background: "accent_wash", minimum: 4.5 },
  { label: "Label on a control", foreground: "control_ink", background: "control", minimum: 4.5 },
  { label: "Label on a hovered control", foreground: "control_ink", background: "control_hover", minimum: 4.5 },
  { label: "Green text on paper", foreground: "green", background: "paper", minimum: 4.5 },
  { label: "Amber text on paper", foreground: "amber", background: "paper", minimum: 4.5 },
  { label: "Red text on paper", foreground: "red", background: "paper", minimum: 4.5 },
  { label: "Red text on the red wash", foreground: "red", background: "red_wash", minimum: 4.5 },
  { label: "Green text on the green wash", foreground: "green", background: "green_wash", minimum: 4.5 },
  { label: "Amber text on the amber wash", foreground: "amber", background: "amber_wash", minimum: 4.5 },
  { label: "Focus ring on paper", foreground: "focus", background: "paper", minimum: 3 },
  { label: "Input edge on a card", foreground: "input_line", background: "card", minimum: 3 },
  ...STATION_SLOTS.flatMap((slot): PairRule[] => [
    { label: `Station ${slot} chip text`, foreground: `station_${slot}_text`, background: `station_${slot}_wash`, minimum: 4.5 },
    { label: `Station ${slot} mark on paper`, foreground: `station_${slot}_mark`, background: "paper", minimum: 3 },
  ]),
  { label: "Slot 6 scarf on paper", foreground: "station_6_scarf", background: "paper", minimum: 3 },
  { label: "Home chip text", foreground: "home_text", background: "home_wash", minimum: 4.5 },
  { label: "Home mark on paper", foreground: "home_mark", background: "paper", minimum: 3 },
]

const parse = (value: string): { readonly rgb: Rgb; readonly alpha: number } => {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex !== null) {
    const digits = hex[1]!
    return { rgb: [0, 2, 4].map((at) => Number.parseInt(digits.slice(at, at + 2), 16)) as unknown as Rgb, alpha: 1 }
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ (\d+(?:\.\d+)?)%)?\)$/.exec(value)
  if (rgb === null) throw new Error(`not a colour: ${value}`)
  return {
    rgb: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])],
    alpha: rgb[4] === undefined ? 1 : Number(rgb[4]) / 100,
  }
}

export const composite = (value: string, over: Rgb): Rgb => {
  const top = parse(value)
  return top.rgb.map((channel, index) => channel * top.alpha + over[index]! * (1 - top.alpha)) as unknown as Rgb
}

const linear = (channel: number): number => {
  const unit = channel / 255
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
}

const luminance = ([red, green, blue]: Rgb): number =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)

export const contrast = (first: Rgb, second: Rgb): number => {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

export const measurePairs = (palette: Palette): readonly PairResult[] =>
  CONTRAST_PAIRS.map((rule) => {
    const background = composite(palette[rule.background], parse(palette.paper).rgb)
    const ratio = contrast(composite(palette[rule.foreground], background), background)
    return {
      ...rule,
      foregroundValue: palette[rule.foreground],
      backgroundValue: palette[rule.background],
      ratio,
      passes: ratio >= rule.minimum,
    }
  })
