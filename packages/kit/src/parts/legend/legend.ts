import { z } from "zod/v4"

import { all, given, isTone, isWords, read, TONE_NAMES, wrong, type Read, type Tone } from "../../given"
import { part } from "../../part"
import { SIGNED } from "./legend.signature"

export type Meaning = { readonly tone: Tone; readonly means: string }

const meaningOf = (value: unknown): Read<Meaning> => {
  if (!Array.isArray(value) || value.length !== 2 || !isWords(value[1]) || value[1].length === 0) return wrong(`an entry is written ["tone", "what it means here"], and this one is ${JSON.stringify(value)}`)
  const [tone, means] = value as [unknown, string]
  return isTone(tone) ? read({ tone, means }) : wrong(`the tone ${String(tone)} is not one of the kit's: a tone is ${TONE_NAMES}`)
}

export const meaningsOf = (value: unknown): Read<readonly Meaning[]> => {
  if (!Array.isArray(value) || value.length === 0) return wrong("a Legend says what at least one tone means")
  const meanings = all(value.map(meaningOf))
  if (meanings.kind === "wrong") return meanings
  const tones = meanings.value.map((one) => one.tone)
  const twice = tones.find((tone, at) => tones.indexOf(tone) !== at)
  return twice === undefined ? meanings : wrong(`the tone ${twice} is said twice: say once what each tone means`)
}

export const Legend = part({
  name: "Legend",
  description: `What each tone of the Table or Lanes beside it means here, in one line: [["good", "Ready to land"], ["waits", "Waits on you"]], with tones of ${TONE_NAMES}. waits is only ever for what waits on the person.`,
  props: z.object({ tones: given(meaningsOf) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [Legend([["good", "Ready to land"], ["warn", "Held by a failing check"], ["plain", "Not started"], ["waits", "Waits on you"]])])', narrow: true },
})
