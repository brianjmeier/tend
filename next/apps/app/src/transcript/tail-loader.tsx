import { useEffect, useState } from "react"

import { Loader } from "../kit/loader"
import { useTimers } from "../kit/tip"

export const LEAF_PHRASES: readonly string[] = [
  "Meditating",
  "Drifting gently",
  "Following the breeze",
  "Listening to the rain",
  "Gathering thoughts",
  "Watching clouds pass",
  "Tending",
  "Steeping quietly",
  "Tracing the current",
  "Floating downstream",
  "Wandering softly",
  "Breathing with the trees",
  "Unfolding slowly",
  "Finding the rhythm",
  "Warming in the sun",
  "Arranging pebbles",
  "Waiting for the tide",
  "Moving with the wind",
  "Letting ideas settle",
  "Resting in the shade",
]

export const ROTATE_EVERY_MS = 6_000

export type Leaves = { readonly random: () => number; readonly still: () => boolean }

const nextLeafPhrase = (current: string, random: () => number): string => {
  const currentIndex = LEAF_PHRASES.indexOf(current)
  const slot = Math.floor(Math.abs(random()) * (LEAF_PHRASES.length - 1)) % (LEAF_PHRASES.length - 1)
  return LEAF_PHRASES[slot >= currentIndex ? slot + 1 : slot]!
}

export function TailLoader({ word, leaves }: { readonly word: string; readonly leaves: Leaves }) {
  const [phrase, setPhrase] = useState("Tending")
  const timers = useTimers()
  useEffect(() => {
    if (leaves.still()) return
    const held: { timer: unknown } = { timer: null }
    const rotate = () => {
      held.timer = timers.setTimeout(() => {
        setPhrase((current) => nextLeafPhrase(current, leaves.random))
        rotate()
      }, ROTATE_EVERY_MS)
    }
    rotate()
    return () => timers.clearTimeout(held.timer)
  }, [word, leaves, timers])
  return (
    <div role="status" aria-label={word} className="flex h-6 items-center gap-2" data-tail-loader="">
      <Loader />
      <span aria-hidden="true" className="font-mono text-fact text-faint" data-leaf-phrase="">
        {phrase}
      </span>
    </div>
  )
}
